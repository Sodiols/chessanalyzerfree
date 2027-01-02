import "server-only";
import { z } from "@/config/zod";
import { ImportError, type ProviderGame } from "../contract";
import { fetchProvider, memo } from "./http";

const PAGE_SIZE = 50;
const NOT_FOUND = "Chess.com has no public player with that name.";

const archivesSchema = z.object({ archives: z.array(z.string()) });
const sideSchema = z.object({ username: z.string(), rating: z.number().optional(), result: z.string() });
const gameSchema = z.object({
  url: z.string(),
  pgn: z.string().optional(),
  end_time: z.number().optional(),
  time_class: z.string().optional(),
  rules: z.string(),
  rated: z.boolean().optional(),
  fen: z.string().optional(),
  white: sideSchema,
  black: sideSchema,
});

function parse<T>(schema: z.ZodType<T>, text: string): T {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new ImportError("malformed", "Chess.com sent an answer that could not be read. Try again later, or paste the PGN.");
  }
}

/** The two public fields a person can edit. Always read fresh, because someone is waiting for a change to appear. */
export async function chessComProfile(username: string): Promise<{ name?: string; location?: string }> {
  const reply = await fetchProvider("chesscom", `/pub/player/${username}`, { accept: "application/json", maxBytes: 50_000, notFound: NOT_FOUND });
  return reply.status === 304 ? {} : parse(z.object({ name: z.string().optional(), location: z.string().optional() }), reply.text);
}

const archiveCache = memo<string[]>(200, 5 * 60_000);

/** Months with games, newest first, as YYYY-MM. */
export function chessComMonths(username: string): Promise<string[]> {
  return archiveCache(username, async () => {
    const reply = await fetchProvider("chesscom", `/pub/player/${username}/games/archives`, { accept: "application/json", maxBytes: 200_000, notFound: NOT_FOUND });
    if (reply.status === 304) return [];
    return parse(archivesSchema, reply.text)
      .archives.map((a) => /\/games\/(\d{4})\/(\d{2})$/.exec(a))
      .flatMap((m) => (m ? [`${m[1]}-${m[2]}`] : []))
      .reverse();
  });
}

const monthCache = memo<ProviderGame[]>(4, 90_000);
/** Last normalized copy with its ETag, so an unchanged month costs the provider a 304. */
const revalidate = new Map<string, { etag: string; games: ProviderGame[] }>();

function month(username: string, year: string, monthNumber: string): Promise<ProviderGame[]> {
  const path = `/pub/player/${username}/games/${year}/${monthNumber}`;
  return monthCache(path, async () => {
    const previous = revalidate.get(path);
    const reply = await fetchProvider("chesscom", path, { accept: "application/json", maxBytes: 25_000_000, etag: previous?.etag, notFound: "Chess.com has no public games for that player and month." });
    if (reply.status === 304) return previous?.games ?? [];
    const games = parse(z.object({ games: z.array(z.unknown()) }), reply.text)
      .games.flatMap((g) => {
        const game = gameSchema.safeParse(g);
        return game.success && game.data.pgn ? [normalize(game.data)] : [];
      })
      .reverse();
    if (reply.etag) {
      revalidate.delete(path);
      revalidate.set(path, { etag: reply.etag, games });
      if (revalidate.size > 4) revalidate.delete(revalidate.keys().next().value!);
    }
    return games;
  });
}

const DRAWS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

function normalize(g: z.infer<typeof gameSchema>): ProviderGame {
  return {
    provider: "chesscom",
    externalId: /\/game\/((?:live|daily)\/\d+)$/.exec(g.url)?.[1] ?? "",
    url: g.url,
    pgn: g.pgn!,
    white: { name: g.white.username, rating: g.white.rating },
    black: { name: g.black.username, rating: g.black.rating },
    result: g.white.result === "win" ? "1-0" : g.black.result === "win" ? "0-1" : DRAWS.has(g.white.result) ? "1/2-1/2" : "*",
    playedAt: g.end_time ? new Date(g.end_time * 1000).toISOString() : undefined,
    speed: g.time_class,
    rated: g.rated,
    finalBoard: g.fen?.split(" ")[0],
    ...(g.rules !== "chess" && { unsupported: g.rules }),
  };
}

export async function chessComGames(username: string, ym: string, page: number) {
  const [year, m] = ym.split("-");
  const all = await month(username, year, m);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  return { games: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page, pages, total: all.length };
}

/** Exact type and ID only. A near miss is reported, never substituted. */
export async function chessComGame(username: string, ym: string, externalId: string): Promise<ProviderGame> {
  const [year, m] = ym.split("-");
  const game = (await month(username, year, m)).find((g) => g.externalId === externalId);
  if (!game) {
    throw new ImportError("not_found", `That game is not in ${username}'s archive for ${ym}. Check the player and the month the game ended. Games played in the last day may not be published yet, so pasting the PGN is faster.`);
  }
  return game;
}
