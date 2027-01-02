import { lineToSan, positionsOf, scoreFor, type Game, type Side } from "@/domain/game";
import { summarize, type Assessment } from "@/domain/scoring";
import { gameFrom, movesTo, tipOf } from "@/features/studio/gameplay/tree";
import { fullMoves, type Continuation } from "./record";

/** A game rebuilt from its moves, for the analysis. It is never stored with the imported ones. */
const gameOf = (startFen: string, ucis: string[], rest: Partial<Game>): Game => ({ ...gameFrom(startFen, lineToSan(startFen, ucis).map((san, i) => ({ san, uci: ucis[i] }))), ...rest });

export type Pair = {
  original: Game;
  mine: Game;
  originalFens: string[];
  mineFens: string[];
  /** The last ply both games have in common. */
  branch: number;
  /** Steps after the branch until the games differ. Null when the new moves repeat the old ones. */
  parted: number | null;
  steps: number;
};

/** Both games from their first move. Step 0 is the position play began from, and step n is n half-moves later in each. */
export function pairOf(c: Continuation): Pair {
  const { original: o } = c;
  const played = fullMoves(c.tree, movesTo(c.tree, tipOf(c.tree)));
  const result = c.result?.result ?? "*";
  const original = gameOf(o.startFen, o.moves, { white: { name: o.white }, black: { name: o.black }, result: o.result, termination: o.termination, playerSide: o.playerSide });
  const mine = gameOf(o.startFen, played, { white: { name: nameOf(c, "w") }, black: { name: nameOf(c, "b") }, result });
  const branch = c.branchPly;
  const [a, b] = [o.moves.slice(branch), played.slice(branch)];
  const first = Array.from({ length: Math.min(a.length, b.length) }, (_, i) => i).find((i) => a[i] !== b[i]);
  return {
    original,
    mine,
    originalFens: positionsOf(o.startFen, original.moves),
    mineFens: positionsOf(o.startFen, mine.moves),
    branch,
    parted: first !== undefined ? first + 1 : a.length !== b.length ? Math.min(a.length, b.length) + 1 : null,
    steps: Math.max(a.length, b.length),
  };
}
export const nameOf = (c: Pick<Continuation, "player">, side: Side) => (!c.player ? (side === "w" ? "White" : "Black") : c.player === side ? "You" : "Stockfish");

export type Numbers = { accuracy: number | null; mistakes: number; blunders: number; moves: number };
/** The decisions of one side after the branch. Both games go through this, with the same search settings behind them. */
export function numbersAfter(assessments: Assessment[], branch: number, side: Side): Numbers {
  const after = assessments.filter((a) => a.ply > branch);
  const s = summarize(after, side);
  return { accuracy: s.accuracy, mistakes: s.counts.mistake ?? 0, blunders: s.counts.blunder ?? 0, moves: after.filter((a) => a.side === side).length };
}

const WORD = { 1: "Win", 0.5: "Draw", 0: "Loss" } as Record<number, string>;
export const resultWord = (result: Game["result"], side: Side) => WORD[scoreFor(result, side) ?? -1] ?? "Not recorded";

/** Says only what the two results say. With an unknown result or a game played from both sides there is nothing to compare. */
export function headline(c: Pick<Continuation, "result" | "player" | "switched" | "original">): string {
  const { result, player } = c;
  if (!result) return "";
  if (!player || c.switched) return result.result === "1/2-1/2" ? "It ends in a draw." : `${result.result === "1-0" ? "White" : "Black"} wins this one.`;
  const now = scoreFor(result.result, player)!;
  const then = scoreFor(c.original.result, player);
  if (then === null) return now === 1 ? "You won." : now === 0.5 ? "You made a draw." : "Try another approach.";
  if (now === 1) return then === 1 ? "You found another way to win." : then === 0 ? "From a loss to a win." : "A better result this time.";
  if (now === 0.5) return then === 0 ? "You saved the position." : then === 0.5 ? "Another draw." : "Try another approach.";
  return "Try another approach.";
}
