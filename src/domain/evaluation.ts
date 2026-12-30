import { z } from "@/config/zod";
import { opposite, type Side, type Terminal } from "./game";

/**
 * White's perspective everywhere. Centipawns and mate distances are different things and never convert into each other.
 * mate > 0: White mates in that many moves. mate < 0: Black does.
 */
export const scoreSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cp"), value: z.number() }),
  z.object({ type: z.literal("mate"), value: z.number().int().refine((n) => n !== 0) }),
]);
export type Score = z.infer<typeof scoreSchema>;

export const engineLineSchema = z.object({
  rank: z.number().int().positive(),
  depth: z.number().int().nonnegative(),
  score: scoreSchema,
  bound: z.enum(["lower", "upper"]).optional(),
  pv: z.array(z.string()),
});
export type EngineLine = z.infer<typeof engineLineSchema>;

export type PositionEval = {
  ply: number;
  /** Depth the best line actually completed. */
  depth: number;
  /** False when the time cap ended the search before the target depth. */
  reachedTarget: boolean;
  lines: EngineLine[];
  terminal?: Terminal;
};

/** UCI scores are from the side to move. This is the one place they are flipped. */
export function toWhite(score: Score, sideToMove: Side): Score {
  return sideToMove === "w" ? score : { type: score.type, value: -score.value || 0 };
}

/**
 * Expected-score model e1: a logistic curve over centipawns, using the coefficient Lichess publishes for
 * rapid games between human players. It describes practical chances, not calibrated odds for these players.
 */
const LOGISTIC = 0.00368208;
export function expectedWhite(score: Score): number {
  if (score.type === "mate") return score.value > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-LOGISTIC * score.value));
}

export function expectedOf(score: Score, side: Side): number {
  const white = expectedWhite(score);
  return side === "w" ? white : 1 - white;
}

export function terminalExpected(terminal: Terminal, side: Side): number {
  return terminal.kind === "draw" ? 0.5 : terminal.winner === side ? 1 : 0;
}

/** Expected score of a searched or finished position. Null when nothing was evaluated. */
export function positionExpected(position: PositionEval | undefined, side: Side): number | null {
  if (!position) return null;
  if (position.terminal) return terminalExpected(position.terminal, side);
  return position.lines[0] ? expectedOf(position.lines[0].score, side) : null;
}

export function formatScore(score: Score): string {
  if (score.type === "mate") return `${score.value < 0 ? "-" : ""}M${Math.abs(score.value)}`;
  const pawns = score.value / 100;
  return `${pawns > 0 ? "+" : pawns < 0 ? "−" : ""}${Math.abs(pawns).toFixed(Math.abs(pawns) >= 10 ? 1 : 2)}`;
}

export function describeScore(score: Score): string {
  if (score.type === "mate") return `${score.value > 0 ? "White" : "Black"} has mate in ${Math.abs(score.value)}`;
  const abs = Math.abs(score.value);
  if (abs < 30) return "The position is about equal";
  const side = score.value > 0 ? "White" : "Black";
  return `${side} is ${abs < 90 ? "slightly better" : abs < 250 ? "clearly better" : "winning"} (${formatScore(score)})`;
}

export function describePosition(position?: PositionEval): string {
  if (!position) return "Not evaluated";
  const t = position.terminal;
  if (t) return t.kind === "checkmate" ? `Checkmate, ${t.winner === "w" ? "White" : "Black"} wins` : `Draw by ${t.reason === "stalemate" ? "stalemate" : "insufficient material"}`;
  return position.lines[0] ? describeScore(position.lines[0].score) : "Not evaluated";
}

export function shortPosition(position?: PositionEval): string {
  if (!position) return "–";
  if (position.terminal) return position.terminal.kind === "draw" ? "½" : position.terminal.winner === "w" ? "1–0" : "0–1";
  return position.lines[0] ? formatScore(position.lines[0].score) : "–";
}

/** Mate against the mover, e.g. "opponent mates in 3". */
export const mateFor = (score: Score, side: Side) => score.type === "mate" && score.value > 0 === (side === "w");
export const mateAgainst = (score: Score, side: Side) => mateFor(score, opposite(side));
