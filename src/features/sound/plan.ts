import { Chess } from "chess.js";
import { ARRIVE, FLIGHT_MS, PIECE_MS, TOUCH_MS } from "@/components/flight";
import { uciToMove, type Game, type Side } from "@/domain/game";
import type { Label } from "@/domain/scoring";
import { LABEL_LOOK } from "@/features/analysis/labels";
import type { Cue, SoundId } from "./manager";

/** When a move made on screen should be heard. A dropped piece, or a board without movement, has landed already. */
export const landing = (dropped = false) => (dropped || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : TOUCH_MS);

/** One physical sound per move. The most telling thing about the move wins. */
export function pieceSound(fenBefore: string, uci: string): SoundId | null {
  const chess = new Chess(fenBefore);
  try {
    const move = chess.move(uciToMove(uci));
    if (chess.isCheckmate()) return "mate";
    if (move.isPromotion()) return "promote";
    if (chess.isCheck()) return "check";
    if (move.isKingsideCastle() || move.isQueensideCastle()) return "castle";
    if (move.isEnPassant()) return "enPassant";
    return move.isCapture() ? "capture" : "move";
  } catch {
    return null;
  }
}

/** One sound for the quality of a move. Good and forced moves say nothing: only the piece is heard, and the badge is enough. */
export function markSound(label?: Label, missed = false): SoundId | null {
  if (!label || label === "good" || label === "forced") return null;
  return missed && (label === "inaccuracy" || label === "mistake") ? "missed" : label;
}

/** How the game ended, seen by the player. Without a known side the way it ended is told, and nobody wins or loses. */
export function resultSound(game: Pick<Game, "result" | "termination" | "playerSide" | "completion">, end: { mate: boolean; stalemate: boolean }): SoundId | null {
  if (game.completion === "study") return null;
  if (end.stalemate) return "stalemate";
  if (game.result === "1/2-1/2") return "draw";
  if (game.result === "*") return "complete";
  if (game.playerSide) return (game.result === "1-0") === (game.playerSide === ("w" satisfies Side)) ? "victory" : "defeat";
  if (end.mate) return null;
  if (/resign/i.test(game.termination ?? "")) return "resignation";
  return /\btime|flag/i.test(game.termination ?? "") ? "timeout" : "complete";
}

export type Moment = {
  piece: SoundId | null;
  label?: Label;
  missed?: boolean;
  result?: SoundId | null;
  /** The piece is already on its square, because it was dropped there or nothing moves on this screen. */
  landed: boolean;
  /** No movement at all: the badge is simply there. */
  still: boolean;
};

/**
 * The order of a move: the piece lands, the badge arrives with its own quiet sound, and a result has the last word.
 * Never two sounds of equal weight at once. Mate speaks for itself, so its badge stays silent.
 */
export function plan({ piece, label, missed, result, landed, still }: Moment): Cue[] {
  const land = landed || still ? 0 : PIECE_MS;
  const cues: Cue[] = piece ? [{ sound: piece, at: landed || still ? 0 : TOUCH_MS }] : [];
  const mark = piece === "mate" ? null : markSound(label, missed);
  let end = land + (piece === "mate" ? 1150 : 450);
  if (mark && label) {
    const { arrival } = LABEL_LOOK[label];
    // Without movement the badge is there at once. A short gap keeps the piece and its verdict apart.
    const at = land + (still ? 90 : arrival === "flight" ? FLIGHT_MS * ARRIVE : arrival.touch);
    cues.push({ sound: mark, at, ...(still && arrival === "flight" && { short: true }) });
    end = at + (mark === "brilliant" ? 950 : 620);
  }
  if (result) cues.push({ sound: result, at: end });
  return cues;
}

const REST_MS = 5000;

/** Stepping back and forth over the same move praises it once. The piece still sounds every time. */
export function praiseOnce(now = () => performance.now()) {
  const heard = new Map<string, number>();
  return (key: string): boolean => {
    const last = heard.get(key);
    heard.set(key, now());
    return last === undefined || now() - last > REST_MS;
  };
}
