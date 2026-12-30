import { Chess } from "chess.js";
import { expectedOf, mateFor, type EngineLine } from "@/domain/evaluation";
import { lineToSan, positionKey, positionsOf, uciToMove, type Game } from "@/domain/game";
import { EVAL_VERSION, THRESHOLDS, type Assessment } from "@/domain/scoring";
import { themeOf } from "@/domain/themes";
import { cachedSearch, type EvalCache, type GameAnalysis } from "@/features/analysis/analyze-game";
import type { ChessEngine } from "@/features/analysis/engine/types";
import type { Puzzle, SolutionStep } from "./types";

/** Settings p1. Deeper than any game analysis, so a solution never rests on the search that suggested it. */
export const PUZZLE_SEARCH = { depth: 20, moveTimeMs: 8000, lines: 4 } as const;
/** Moves this close to the best are accepted as equally good. */
export const EQUIVALENT = 0.02;
/** Everything else has to be clearly worse than the accepted moves. */
export const MARGIN = 0.1;
const MAX_EQUIVALENT = 2;
const MAX_STEPS = 3;
const MIN_DEPTH = 14;

export type Rejection = "unstable" | "ambiguous" | "trivial" | "small" | "shallow";
export type Candidate = { ply: number; assessment: Assessment };

/** Your own confirmed errors, largest first. */
export function candidates(game: Game, analysis: GameAnalysis): Candidate[] {
  if (!game.playerSide) return [];
  return analysis.assessments
    .filter((a) => a.side === game.playerSide && a.confidence === "verified" && (a.label === "mistake" || a.label === "blunder" || a.missedMate))
    .sort((a, b) => b.loss! - a.loss!)
    .map((assessment) => ({ ply: assessment.ply, assessment }));
}

type Judged = { accept: string[]; margin: number; depth: number; best: EngineLine };

/** Splits the moves into "as good as the best" and "clearly worse". Anything in between makes the position ambiguous. */
function judge(lines: EngineLine[], side: "w" | "b"): Judged | Rejection {
  const [best] = lines;
  const top = expectedOf(best.score, side);
  const mating = mateFor(best.score, side);
  const same = (l: EngineLine) => (mating ? mateFor(l.score, side) : top - expectedOf(l.score, side) <= EQUIVALENT);
  const accept = lines.filter(same);
  const rest = lines.filter((l) => !same(l));
  // If every listed move is good there may be more that were not listed.
  if (accept.length > MAX_EQUIVALENT || (!rest.length && accept.length > 1)) return "ambiguous";
  const margin = rest.length ? top - Math.max(...rest.map((l) => expectedOf(l.score, side))) : 1;
  if (margin < MARGIN) return "ambiguous";
  return { accept: accept.map((l) => l.pv[0]), margin, depth: best.depth, best };
}

/**
 * Turns one error into an exercise, or says why it cannot be one. The first decision and every later one must have a clear
 * answer at the deeper search. The defence shown is the engine's strongest reply, and the whole tree is replayed legally.
 */
export async function makePuzzle(engine: ChessEngine, cache: EvalCache, game: Game, candidate: Candidate, signal: AbortSignal): Promise<Puzzle | Rejection> {
  const { ply, assessment: a } = candidate;
  const fens = positionsOf(game.startFen, game.moves);
  const fen = fens[ply - 1];
  const move = game.moves[ply - 1];
  const side = move.side;
  const search = (moves: string[], multiPv: number) =>
    cachedSearch(engine, cache, { startFen: game.startFen, moves, depth: PUZZLE_SEARCH.depth, moveTimeMs: PUZZLE_SEARCH.moveTimeMs, multiPv, signal });

  const legal = new Chess(fen).moves({ verbose: true });
  if (legal.length < 3) return "trivial";
  const root = game.moves.slice(0, ply - 1).map((m) => m.uci);
  const first = await search(root, PUZZLE_SEARCH.lines);
  if (!first.lines[0] || first.depth < MIN_DEPTH) return "shallow";
  const judged = judge(first.lines, side);
  if (typeof judged === "string") return judged;
  // The game analysis and this deeper search must agree on an answer, and on the played move being worse.
  if (!judged.accept.includes(a.best?.pv[0] ?? "")) return "unstable";
  if (judged.accept.includes(move.uci)) return "unstable";
  const playedLine = first.lines.find((l) => l.pv[0] === move.uci) ?? (await cachedSearch(engine, cache, { startFen: game.startFen, moves: root, depth: PUZZLE_SEARCH.depth, moveTimeMs: PUZZLE_SEARCH.moveTimeMs, multiPv: 1, searchMoves: [move.uci], signal })).lines[0];
  if (!playedLine) return "unstable";
  const loss = expectedOf(judged.best.score, side) - expectedOf(playedLine.score, side);
  if (loss < THRESHOLDS.inaccuracy) return "small";
  // Taking back on the square where the opponent just captured teaches nothing.
  const previous = game.moves[ply - 2];
  const recapture = previous?.san.includes("x") && judged.accept[0].slice(2, 4) === previous.uci.slice(2, 4);
  if (recapture && !mateFor(judged.best.score, side)) return "trivial";

  const solution: SolutionStep[] = [];
  let line = root;
  let current: Judged | null = judged;
  let margin = judged.margin;
  while (current) {
    const step: SolutionStep = { accept: current.accept, replies: {} };
    solution.push(step);
    // Only a single accepted move can continue, so every branch of a longer line stays verified.
    let next: Judged | null = null;
    for (const uci of current.accept) {
      const after: string[] = [...line, uci];
      if (new Chess(replay(game.startFen, after)).isGameOver()) continue;
      const reply = await search(after, 1);
      const defence = reply.lines[0]?.pv[0];
      if (!defence) continue;
      step.replies[uci] = defence;
      if (current.accept.length > 1 || solution.length >= MAX_STEPS) continue;
      const position = [...after, defence];
      const chess = new Chess(replay(game.startFen, position));
      if (chess.isGameOver() || chess.moves().length < 2) continue;
      const result = await search(position, PUZZLE_SEARCH.lines);
      const verdict = result.lines[0] && result.depth >= MIN_DEPTH ? judge(result.lines, side) : "shallow";
      if (typeof verdict === "string") continue;
      next = verdict;
      line = position;
    }
    if (next) margin = Math.min(margin, next.margin);
    current = next;
  }
  if (!solutionIsLegal(fen, solution)) return "unstable";

  return {
    id: `${positionKey(fen)}|p1`,
    gameId: game.id,
    ply,
    fen,
    side,
    playedSan: move.san,
    theme: themeOf(a, move, fen),
    phase: a.phase,
    loss: Math.round(loss * 1000) / 1000,
    solution,
    verification: { engineBuild: engine.build, evalVersion: EVAL_VERSION, depth: judged.depth, lines: PUZZLE_SEARCH.lines, margin: Math.round(margin * 1000) / 1000 },
    confidence: margin >= 0.2 && judged.depth >= 18 ? "high" : "medium",
    createdAt: new Date().toISOString(),
  };
}

const replay = (startFen: string, moves: string[]) => positionsOf(startFen, moves.map((uci) => ({ uci }))).at(-1)!;

/** Plays every accepted move and reply from the puzzle position. */
export function solutionIsLegal(fen: string, solution: SolutionStep[]): boolean {
  if (!solution.length) return false;
  const chess = new Chess(fen);
  for (const [i, step] of solution.entries()) {
    if (!step.accept.length || (i < solution.length - 1 && step.accept.length !== 1)) return false;
    for (const uci of step.accept) if (lineToSan(chess.fen(), step.replies[uci] ? [uci, step.replies[uci]] : [uci]).length !== (step.replies[uci] ? 2 : 1)) return false;
    if (i === solution.length - 1) break;
    const reply = step.replies[step.accept[0]];
    if (!reply) return false;
    chess.move(uciToMove(step.accept[0]));
    chess.move(uciToMove(reply));
  }
  return true;
}
