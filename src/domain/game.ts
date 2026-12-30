import { Chess } from "chess.js";
import { z } from "@/config/zod";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const sideSchema = z.enum(["w", "b"]);
export type Side = z.infer<typeof sideSchema>;

export const moveSchema = z.object({
  ply: z.number().int().positive(),
  side: sideSchema,
  moveNumber: z.number().int().nonnegative(),
  san: z.string(),
  uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
  promotion: z.enum(["q", "r", "b", "n"]).optional(),
  /** Seconds left on the mover's clock after the move. Absent when the PGN has no clock tag. */
  clock: z.number().nonnegative().optional(),
  comment: z.string().optional(),
  nags: z.array(z.number().int()).optional(),
  /** Original side variations, kept as written so a private export loses nothing. */
  variations: z.array(z.string()).optional(),
});
export type GameMove = z.infer<typeof moveSchema>;

const playerSchema = z.object({
  name: z.string(),
  rating: z.number().int().positive().optional(),
  title: z.string().optional(),
});

export const gameSchema = z.object({
  /** Stable identity: provider + exact external ID, or a content fingerprint for uploads. */
  id: z.string().min(1).max(200),
  source: z.enum(["chesscom", "lichess", "pgn"]),
  externalId: z.string().optional(),
  url: z.string().url().optional(),
  white: playerSchema,
  black: playerSchema,
  result: z.enum(["1-0", "0-1", "1/2-1/2", "*"]),
  termination: z.string().optional(),
  event: z.string().optional(),
  /** ISO timestamp, or an ISO date when the time is unknown. */
  playedAt: z.string().optional(),
  timeControl: z.string().optional(),
  /** False for casual games. Absent when the source does not say. */
  rated: z.boolean().optional(),
  /** Comment written before the first move. */
  intro: z.string().optional(),
  pgn: z.string(),
  startFen: z.string(),
  moves: z.array(moveSchema),
  completion: z.enum(["finished", "unconfirmed", "study"]),
  /** Which side belongs to the person using the app. Never guessed. */
  playerSide: sideSchema.optional(),
  importedAt: z.string(),
});
export type Game = z.infer<typeof gameSchema>;
export type GameDraft = Omit<Game, "id" | "source" | "importedAt">;

/** Position i is the board after ply i. Position 0 is the starting position. */
export function positionsOf(startFen: string, moves: { uci: string }[]): string[] {
  const chess = new Chess(startFen);
  const fens = [chess.fen()];
  for (const move of moves) {
    chess.move(uciToMove(move.uci));
    fens.push(chess.fen());
  }
  return fens;
}

export function uciToMove(uci: string) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

export const turnOf = (fen: string): Side => (fen.split(" ")[1] === "b" ? "b" : "w");
export const opposite = (side: Side): Side => (side === "w" ? "b" : "w");

/** Position identity for transpositions: ignores the halfmove clock and move number. */
export const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

export type Terminal = { kind: "checkmate"; winner: Side } | { kind: "draw"; reason: "stalemate" | "insufficient" };

/** Only positions where play is over by rule. Repetition and the fifty-move rule need a claim, so they are not terminal. */
export function terminalOf(fen: string): Terminal | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { kind: "checkmate", winner: opposite(turnOf(fen)) };
  if (chess.isStalemate()) return { kind: "draw", reason: "stalemate" };
  if (chess.isInsufficientMaterial()) return { kind: "draw", reason: "insufficient" };
  return null;
}

/** Legal replay of a UCI line. Stops at the first illegal move and returns what was legal. */
export function lineToSan(fen: string, line: string[]): string[] {
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of line) {
    try {
      sans.push(chess.move(uciToMove(uci)).san);
    } catch {
      break;
    }
  }
  return sans;
}

/** "12. Nf3 Nc6 13. Bb5" with correct numbering from any position. */
export function formatLine(fen: string, line: string[]): string {
  let number = Number(fen.split(" ")[5]) || 1;
  let side = turnOf(fen);
  return lineToSan(fen, line)
    .map((san, i) => {
      const prefix = side === "w" ? `${number}. ` : i === 0 ? `${number}... ` : "";
      if (side === "b") number++;
      side = opposite(side);
      return prefix + san;
    })
    .join(" ");
}

export type TimeClass = "bullet" | "blitz" | "rapid" | "classical" | "daily" | "unknown";

/** Estimated duration = base + 40 increments, the usual convention for grouping time controls. */
export function timeClass(timeControl?: string): TimeClass {
  if (!timeControl) return "unknown";
  if (/^\d+\/\d+$/.test(timeControl)) return "daily";
  const match = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(timeControl);
  if (!match) return "unknown";
  const total = Number(match[1]) + 40 * Number(match[2] ?? 0);
  return total < 180 ? "bullet" : total < 600 ? "blitz" : total < 1800 ? "rapid" : "classical";
}

export function scoreFor(result: Game["result"], side: Side): number | null {
  if (result === "*") return null;
  if (result === "1/2-1/2") return 0.5;
  return (result === "1-0") === (side === "w") ? 1 : 0;
}
