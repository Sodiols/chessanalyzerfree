import { Chess } from "chess.js";
import { expectedOf, mateAgainst, mateFor, positionExpected, terminalExpected, type EngineLine, type PositionEval } from "./evaluation";
import { terminalOf, type GameMove, type Side } from "./game";
import { material, materialSwing, offersMaterial } from "./tactics";

/** Bump when thresholds, the expected-score model or label rules change. Stored with every result. */
export const EVAL_VERSION = "e1.2";

export const THRESHOLDS = {
  excellent: 0.02,
  good: 0.05,
  inaccuracy: 0.1,
  mistake: 0.2,
  /** Above/below these the result is no longer in doubt, so labels stop at Inaccuracy. */
  decidedWin: 0.9,
  decidedLoss: 0.1,
  greatGap: 0.15,
  /** Losses at or above this are searched again before a strong label is used. */
  verify: 0.04,
} as const;

export const LABELS = ["brilliant", "great", "book", "best", "excellent", "good", "forced", "inaccuracy", "mistake", "blunder"] as const;
export type Label = (typeof LABELS)[number];

export type Verification = {
  ply: number;
  depth: number;
  /** Top lines from the position before the move. */
  lines: EngineLine[];
  /** The played move searched from the same root, to the same budget. */
  played: EngineLine;
};

export type Assessment = {
  ply: number;
  side: Side;
  label: Label | null;
  /** Expected score given up, 0 to 1. Null when either position was not evaluated. */
  loss: number | null;
  best?: EngineLine;
  played?: EngineLine;
  confidence: "verified" | "single" | "limited" | "none";
  /** The opponent had just erred and this move let them off. Counted apart from the label. */
  missedOpportunity: boolean;
  missedMate: boolean;
  allowedMate: boolean;
  phase: Phase;
};
export type Phase = "opening" | "middlegame" | "endgame";

export type AssessInput = {
  move: GameMove;
  fenBefore: string;
  fenAfter: string;
  before?: PositionEval;
  after?: PositionEval;
  verification?: Verification;
  inBook: boolean;
  previous?: Assessment;
};

export function phaseOf(fen: string, ply: number): Phase {
  const pawns = fen.split(" ")[0].replace(/[^pP]/g, "").length;
  const pieces = material(fen, "w") + material(fen, "b") - pawns;
  if (pieces <= 26) return "endgame";
  return ply <= 20 ? "opening" : "middlegame";
}

/**
 * Compares the best continuation from position i with the played continuation from the same position,
 * both seen by the player who moved. The recommendation in position i+1 belongs to the opponent and is never used as an alternative.
 */
export function assessMove(input: AssessInput): Assessment {
  const { move, before, after, verification: v, fenBefore, fenAfter } = input;
  const side = move.side;
  const base = {
    ply: move.ply,
    side,
    missedOpportunity: false,
    missedMate: false,
    allowedMate: false,
    phase: phaseOf(fenBefore, move.ply),
  };
  const ended = terminalOf(fenAfter);
  const best = v?.lines[0] ?? before?.lines[0];
  const bestExpected = best ? expectedOf(best.score, side) : null;
  const playedIsBest = best?.pv[0] === move.uci;
  const played = v?.played ?? (playedIsBest ? best : childLine(move, after));
  const playedExpected = ended ? terminalExpected(ended, side) : playedIsBest ? bestExpected : v ? expectedOf(v.played.score, side) : positionExpected(after, side);
  const legalMoves = new Chess(fenBefore).moves().length;

  if (bestExpected === null || playedExpected === null) {
    return { ...base, best, played, loss: null, confidence: "none", label: legalMoves === 1 ? "forced" : null };
  }

  const checkmates = ended?.kind === "checkmate";
  const loss = checkmates || playedIsBest ? 0 : Math.max(0, bestExpected - playedExpected);
  const limited = !v && (before?.reachedTarget === false || after?.reachedTarget === false);
  const confidence: Assessment["confidence"] = v || checkmates ? "verified" : limited ? "limited" : "single";
  const missedMate = !!best && mateFor(best.score, side) && !checkmates && !(played && mateFor(played.score, side)) && !playedIsBest;
  const allowedMate = !!played && mateAgainst(played.score, side) && !(best && mateAgainst(best.score, side));
  const missedOpportunity = (input.previous?.loss ?? 0) >= THRESHOLDS.inaccuracy && loss >= THRESHOLDS.inaccuracy;

  return {
    ...base,
    best,
    played,
    loss,
    confidence,
    missedMate,
    allowedMate,
    missedOpportunity,
    label: labelFor({ ...input, loss, bestExpected, playedExpected, playedIsBest, confidence, legalMoves, best, checkmates }),
  };
}

/** The search of position i+1 already describes the played move. Re-root it so it reads from position i. */
function childLine(move: GameMove, after?: PositionEval): EngineLine | undefined {
  const line = after?.lines[0];
  return line && { ...line, rank: 1, pv: [move.uci, ...line.pv] };
}

type LabelInput = AssessInput & {
  loss: number;
  bestExpected: number;
  playedExpected: number;
  playedIsBest: boolean;
  confidence: Assessment["confidence"];
  legalMoves: number;
  best?: EngineLine;
  checkmates: boolean;
};

/**
 * Precedence: Forced, Book, Brilliant, Great, then by loss. Book yields to a real loss because opening
 * catalogues include known traps. Strong labels need a second, deeper search.
 */
function labelFor(i: LabelInput): Label {
  const t = THRESHOLDS;
  if (i.legalMoves === 1) return "forced";
  if (i.inBook && i.loss < t.inaccuracy) return "book";
  if (i.checkmates) return "best";
  if (i.loss <= t.excellent && i.confidence === "verified" && i.verification) {
    if (isBrilliant(i)) return "brilliant";
    if (isGreat(i)) return "great";
  }
  if (i.playedIsBest || i.loss < 0.001) return "best";
  if (i.loss <= t.excellent) return "excellent";
  if (i.loss <= t.good) return "good";
  const decided = i.playedExpected >= t.decidedWin || i.bestExpected <= t.decidedLoss;
  if (i.loss <= t.inaccuracy || decided || i.confidence !== "verified") return "inaccuracy";
  return i.loss <= t.mistake ? "mistake" : "blunder";
}

function secondExpected(i: LabelInput): number | null {
  const other = i.verification?.lines.find((l) => l.pv[0] !== i.move.uci);
  return other ? expectedOf(other.score, i.move.side) : null;
}

/** The only move that holds the evaluation, excluding obvious recaptures and settled positions. */
function isGreat(i: LabelInput): boolean {
  const second = secondExpected(i);
  if (!i.playedIsBest || second === null) return false;
  const recapture = i.move.san.includes("x") && i.previous?.played?.pv[0]?.slice(2, 4) === i.move.uci.slice(2, 4);
  return !recapture && i.bestExpected - second >= THRESHOLDS.greatGap && i.bestExpected >= 0.4 && second <= THRESHOLDS.decidedWin;
}

/**
 * A real offer: material can be taken, the position still holds at the deeper search, the material stays given
 * up along the verified line (or it ends in mate), and there was no comparably winning quiet choice.
 */
function isBrilliant(i: LabelInput): boolean {
  const v = i.verification!;
  if (i.playedExpected < 0.5 || !offersMaterial(i.fenBefore, i.move.uci)) return false;
  const second = secondExpected(i);
  if (second !== null && second >= THRESHOLDS.decidedWin) return false;
  if (mateFor(v.played.score, i.move.side)) return true;
  const line = v.played.pv.slice(0, 6);
  return line.length >= 4 && materialSwing(i.fenBefore, line, i.move.side) <= -2;
}

/** Our own per-move accuracy: 100 for no loss, about 64 for a 0.10 loss and 41 for a 0.20 loss. */
export const moveAccuracy = (loss: number) => 100 * Math.exp(-4.5 * loss);

export const MIN_COVERAGE = 0.8;
export const MIN_MOVES = 5;

export type SideSummary = {
  accuracy: number | null;
  /** Moves that could count: not book and not forced. */
  eligible: number;
  scored: number;
  counts: Partial<Record<Label, number>>;
  missedOpportunities: number;
};

/**
 * Accuracy a1: the average of the arithmetic and harmonic means of per-move accuracy, so one serious error is felt
 * without erasing a good game. Withheld below 5 scored moves or 80% coverage.
 */
export function summarize(assessments: Assessment[], side: Side): SideSummary {
  const own = assessments.filter((a) => a.side === side);
  const eligible = own.filter((a) => a.label !== "book" && a.label !== "forced");
  const values = eligible.filter((a) => a.loss !== null).map((a) => Math.max(5, moveAccuracy(a.loss!)));
  const counts: SideSummary["counts"] = {};
  for (const a of own) if (a.label) counts[a.label] = (counts[a.label] ?? 0) + 1;
  const enough = values.length >= MIN_MOVES && values.length / eligible.length >= MIN_COVERAGE;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const harmonic = values.length / values.reduce((s, v) => s + 1 / v, 0);
  return {
    accuracy: enough ? Math.round((mean + harmonic) * 5) / 10 : null,
    eligible: eligible.length,
    scored: values.length,
    counts,
    missedOpportunities: own.filter((a) => a.missedOpportunity).length,
  };
}

/** A mate that appears or disappears only matters if the result was still open. In a lost position it changes nothing. */
export const changesMate = (a: Assessment) => (a.missedMate || a.allowedMate) && (a.loss ?? 0) > THRESHOLDS.good;

/** Moments worth showing first: strong errors, missed or allowed mates, and exceptional moves. */
export const isCritical = (a: Assessment) =>
  a.label === "mistake" || a.label === "blunder" || a.label === "brilliant" || a.label === "great" || changesMate(a) || a.missedOpportunity;

export const isError = (a: Assessment) => a.label === "mistake" || a.label === "blunder" || a.label === "inaccuracy";

/** Provisional loss from the first pass, used to choose which moves deserve a deeper search. */
export function provisionalLoss(move: GameMove, before?: PositionEval, after?: PositionEval): number | null {
  const best = before?.lines[0];
  if (!best) return null;
  if (best.pv[0] === move.uci) return 0;
  const a = positionExpected(after, move.side);
  return a === null ? null : Math.max(0, expectedOf(best.score, move.side) - a);
}
