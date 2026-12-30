import { z } from "@/config/zod";

export const chessComUsername = z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,30}$/, "Chess.com usernames use 2 to 30 letters, numbers, dashes or underscores.");
export const lichessUsername = z.string().trim().regex(/^[A-Za-z0-9_-]{2,30}$/, "Lichess usernames use 2 to 30 letters, numbers, dashes or underscores.");

const player = z.object({ name: z.string(), rating: z.number().optional() });

/** What a game picker needs, plus the PGN so choosing a game needs no second request. */
export const providerGameSchema = z.object({
  provider: z.enum(["chesscom", "lichess"]),
  externalId: z.string(),
  url: z.string(),
  pgn: z.string(),
  white: player,
  black: player,
  result: z.enum(["1-0", "0-1", "1/2-1/2", "*"]),
  playedAt: z.string().optional(),
  speed: z.string().optional(),
  rated: z.boolean().optional(),
  /** Set when the rules are not standard chess. */
  unsupported: z.string().optional(),
  /** Board the provider reports at the end, used to verify the PGN. */
  finalBoard: z.string().optional(),
});
export type ProviderGame = z.infer<typeof providerGameSchema>;

export const archivesResponse = z.object({ months: z.array(z.string().regex(/^\d{4}-\d{2}$/)) });
export const gamesResponse = z.object({ games: z.array(providerGameSchema), page: z.number(), pages: z.number(), total: z.number() });
export const gameResponse = z.object({ game: providerGameSchema });

export const ERROR_CODES = ["invalid", "not_found", "in_progress", "rate_limited", "blocked", "unavailable", "too_large", "malformed", "offline"] as const;
export type ImportErrorCode = (typeof ERROR_CODES)[number];
export const errorResponse = z.object({ error: z.object({ code: z.enum(ERROR_CODES), message: z.string(), retryAfter: z.number().optional() }) });

export class ImportError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ImportError";
  }
}
