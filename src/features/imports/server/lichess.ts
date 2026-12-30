import "server-only";
import { z } from "@/config/zod";
import { ImportError, type ProviderGame } from "../contract";
import { fetchProvider, memo } from "./http";

const header = (pgn: string, name: string) => new RegExp(`^\\[${name} "([^"]*)"\\]`, "m").exec(pgn)?.[1];
const STANDARD = new Set(["standard", "from position", "fromposition"]);
const rating = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

const gameCache = memo<ProviderGame>(100, 60 * 60_000);

export function lichessGame(id: string): Promise<ProviderGame> {
  return gameCache(id, async () => {
    const reply = await fetchProvider("lichess", `/game/export/${id}?clocks=true&evals=false&literate=false`, {
      accept: "application/x-chess-pgn",
      maxBytes: 500_000,
      notFound: "Lichess has no public game with that ID. Check the link, or paste the PGN.",
    });
    const pgn = reply.status === 200 ? reply.text.trim() : "";
    if (header(pgn, "GameId") !== id && !header(pgn, "Site")?.endsWith(id)) throw new ImportError("malformed", "Lichess sent an answer that could not be read. Try again later, or paste the PGN.");
    return fromPgn(id, pgn);
  });
}

function fromPgn(id: string, pgn: string): ProviderGame {
  const result = header(pgn, "Result");
  const variant = header(pgn, "Variant");
  if (result !== "1-0" && result !== "0-1" && result !== "1/2-1/2") {
    throw new ImportError("in_progress", "This game has no final result yet. Only finished games can be analyzed.");
  }
  const date = header(pgn, "UTCDate")?.replaceAll(".", "-");
  const time = header(pgn, "UTCTime");
  return {
    provider: "lichess",
    externalId: id,
    url: `https://lichess.org/${id}`,
    pgn,
    white: { name: header(pgn, "White") ?? "White", rating: rating(header(pgn, "WhiteElo")) },
    black: { name: header(pgn, "Black") ?? "Black", rating: rating(header(pgn, "BlackElo")) },
    result,
    playedAt: date && time ? `${date}T${time}Z` : undefined,
    ...(variant && !STANDARD.has(variant.toLowerCase()) && { unsupported: variant }),
  };
}

const listed = z.object({ id: z.string().regex(/^[A-Za-z0-9]{8}$/), pgn: z.string(), speed: z.string().optional(), createdAt: z.number() });
const listCache = memo<{ games: ProviderGame[]; next?: number }>(20, 60_000);
const MAX = 40;

/** Newest finished games first. `until` continues further back and `since` limits an incremental sync. */
export function lichessGames(username: string, range: { until?: number; since?: number }) {
  const query = new URLSearchParams({ max: String(MAX), pgnInJson: "true", clocks: "true", finished: "true", moves: "true" });
  if (range.until) query.set("until", String(range.until));
  if (range.since) query.set("since", String(range.since));
  return listCache(`${username.toLowerCase()}?${query}`, async () => {
    const reply = await fetchProvider("lichess", `/api/games/user/${username}?${query}`, { accept: "application/x-ndjson", maxBytes: 3_000_000, notFound: "Lichess has no public player with that name." });
    const rows = reply.status === 200 ? reply.text.split("\n").filter(Boolean) : [];
    let last: number | undefined;
    const games = rows.flatMap((row) => {
      try {
        const g = listed.parse(JSON.parse(row));
        last = g.createdAt;
        return [{ ...fromPgn(g.id, g.pgn.trim()), speed: g.speed }];
      } catch {
        return [];
      }
    });
    return { games, ...(rows.length === MAX && last && { next: last - 1 }) };
  });
}
