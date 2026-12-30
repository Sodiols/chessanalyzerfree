import { z } from "@/config/zod";
import { positionsOf, type Game } from "@/domain/game";
import { buildGame, PgnError, splitPgn, toGame, type RawGame } from "@/domain/pgn";
import { archivesResponse, errorResponse, gameResponse, gamesResponse, ImportError, providerGameSchema, type ProviderGame } from "./contract";

async function call<S extends z.ZodType>(path: string, query: Record<string, string | number | undefined>, schema: S, signal?: AbortSignal): Promise<z.infer<S>> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value));
  let response: Response;
  try {
    response = await fetch(`/api/import/${path}?${params}`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ImportError("offline", navigator.onLine === false ? "You are offline. Pasted and uploaded PGN still works." : "The import service could not be reached. Try again, or paste the PGN.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const known = errorResponse.safeParse(body);
    throw known.success ? new ImportError(known.data.error.code, known.data.error.message, known.data.error.retryAfter) : new ImportError("unavailable", "The import service failed. Try again, or paste the PGN.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ImportError("malformed", "The import service sent an answer that could not be read.");
  return parsed.data;
}

const lichessList = z.object({ games: z.array(providerGameSchema), next: z.number().optional() });

export const importApi = {
  lichessGame: async (id: string, signal?: AbortSignal) => (await call("lichess/game", { id }, gameResponse, signal)).game,
  lichessGames: (username: string, range: { until?: number; since?: number } = {}, signal?: AbortSignal) => call("lichess/games", { username, ...range }, lichessList, signal),
  chessComMonths: async (username: string, signal?: AbortSignal) => (await call("chesscom/archives", { username }, archivesResponse, signal)).months,
  chessComGames: (username: string, month: string, page = 1, signal?: AbortSignal) => call("chesscom/games", { username, month, page }, gamesResponse, signal),
  chessComGame: async (username: string, month: string, game: string, signal?: AbortSignal) => (await call("chesscom/games", { username, month, game }, gameResponse, signal)).game,
};

/** Replays the provider's PGN and checks it against the final board the provider reports. */
export async function fromProvider(p: ProviderGame): Promise<Game> {
  if (p.unsupported) throw new ImportError("invalid", `This is a ${p.unsupported} game. Only standard chess rules can be analyzed.`);
  const draft = buildGame(splitPgn(p.pgn)[0]);
  if (p.result === "*" || draft.result === "*") throw new ImportError("in_progress", "This game has no final result yet. Only finished games can be analyzed.");
  if (p.finalBoard && positionsOf(draft.startFen, draft.moves).at(-1)!.split(" ")[0] !== p.finalBoard) {
    throw new ImportError("malformed", "The moves in this game do not lead to the final position the site reports, so it was not imported.");
  }
  return toGame({ ...draft, playedAt: draft.playedAt ?? p.playedAt, rated: p.rated ?? draft.rated }, { source: p.provider, externalId: p.externalId, url: p.url });
}

export type PgnChoice = { index: number; white: string; black: string; result: string; date?: string; moves: number; error?: string; raw: RawGame };

/** Reads every game in a file. Broken games are listed with their error so the rest stay usable. */
export function readPgn(text: string): PgnChoice[] {
  const games = splitPgn(text);
  if (!games.length) throw new PgnError("No chess game was found in this text. Paste moves such as 1. e4 e5, or a full PGN.");
  return games.map((raw, index) => {
    const h = raw.headers;
    const base = { index, white: h.White ?? "White", black: h.Black ?? "Black", result: h.Result ?? raw.result ?? "*", date: h.UTCDate ?? h.Date, moves: Math.ceil(raw.moves.length / 2), raw };
    try {
      buildGame(raw);
      return base;
    } catch (error) {
      return { ...base, error: error instanceof Error ? error.message : "This game could not be read." };
    }
  });
}

export const fromPgnChoice = (choice: PgnChoice): Promise<Game> => toGame(buildGame(choice.raw), { source: "pgn" });
