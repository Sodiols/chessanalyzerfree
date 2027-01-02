import { z } from "@/config/zod";
import { expectedOf, mateAgainst } from "@/domain/evaluation";
import { opposite, positionsOf, scoreFor, uciToMove, type Game, type Side } from "@/domain/game";
import { EVAL_VERSION, type Assessment } from "@/domain/scoring";
import { material } from "@/domain/tactics";
import type { GameAnalysis } from "@/features/analysis/analyze-game";
import { Chess } from "chess.js";
import type { Continuation } from "./record";

export const KINDS = {
  material: { text: "Can you win without losing your material advantage?", name: "Keeping a material advantage", goal: "win" },
  convert: { text: "Can you convert this winning position?", name: "Converting winning positions", goal: "win" },
  mate: { text: "Can you avoid the checkmate?", name: "Seeing mate threats", goal: "hold" },
  defend: { text: "Can you defend against this attack?", name: "Defending against attacks", goal: "hold" },
  save: { text: "Can you save this endgame?", name: "Holding endgames", goal: "hold" },
  better: { text: "Can you find a better continuation?", name: "Finding the better move", goal: "improve" },
} as const;
export type Kind = keyof typeof KINDS;
export const GOAL = { win: "Win it.", hold: "Do not lose it.", improve: "Get more than in the game." } as const;

export const challengeSchema = z.object({ id: z.string().min(1).max(220), kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]) });
export type Challenge = { id: string; kind: Kind; game: Game; ply: number; fen: string; side: Side; loss: number };

const PER_GAME = 2;

/** Checks the line that followed: how many of the opponent's next moves gave check. */
function checksAfter(fen: string, line: string[], attacker: Side): number {
  const chess = new Chess(fen);
  let checks = 0;
  for (const uci of line.slice(0, 7)) {
    try {
      const move = chess.move(uciToMove(uci));
      if (move.color === attacker && chess.isCheck()) checks++;
    } catch {
      break;
    }
  }
  return checks;
}

/** What makes the position worth playing, or null. Every reason is read from the confirmed analysis and from the board. */
function kindOf(game: Game, a: Assessment, fen: string): Kind | null {
  const { side, best, played } = a;
  if (!best || !played || a.loss === null) return null;
  const before = expectedOf(best.score, side);
  const after = expectedOf(played.score, side);
  const result = scoreFor(game.result, side);
  // Without a recorded result nobody can say whether a new one is better.
  if (result === null) return null;
  const ahead = material(fen, side) - material(fen, opposite(side));
  // A lead of a rook or more that was nearly the full point, and then was not.
  if (before >= 0.8 && after < 0.65 && result !== 1) return ahead >= 3 ? "material" : "convert";
  if (before < 0.35) return null;
  if (mateAgainst(played.score, side)) return "mate";
  if (before < 0.8 && after <= 0.3) {
    if (checksAfter(fen, played.pv, opposite(side)) >= 2) return "defend";
    if (a.phase === "endgame") return "save";
  }
  return before >= 0.45 && before - after >= 0.2 && result !== 1 ? "better" : null;
}

/**
 * At most two per game, the costliest first. Only mistakes of the person that a second, deeper search confirmed, with the game still
 * open and a real choice on the board.
 */
export function challengesOf(game: Game, analysis: GameAnalysis | undefined): Challenge[] {
  if (!game.playerSide || game.completion === "study" || analysis?.status !== "complete" || analysis.evalVersion !== EVAL_VERSION) return [];
  return analysis.assessments
    .flatMap((a) => {
      if (a.side !== game.playerSide || a.confidence !== "verified" || (a.label !== "mistake" && a.label !== "blunder")) return [];
      const fen = positionsOf(game.startFen, game.moves.slice(0, a.ply - 1)).at(-1)!;
      if (new Chess(fen).moves().length < 5) return [];
      const kind = kindOf(game, a, fen);
      return kind ? [{ id: `${game.id}#${a.ply}`, kind, game, ply: a.ply, fen, side: a.side, loss: a.loss! }] : [];
    })
    .sort((a, b) => b.loss - a.loss)
    .slice(0, PER_GAME);
}

/** Whether a finished try reached the goal. Null while it is open, or when nobody can say whose result it is. */
export function succeeded(c: Pick<Continuation, "challenge" | "result" | "player" | "switched" | "original">): boolean | null {
  if (!c.challenge || !c.result || !c.player || c.switched) return null;
  const score = scoreFor(c.result.result, c.player)!;
  const { goal } = KINDS[c.challenge.kind];
  if (goal === "win") return score === 1;
  if (goal === "hold") return score > 0;
  return score > (scoreFor(c.original.result, c.player) ?? 0);
}

export type Progress = { attempts: number; successes: number; unassisted: boolean; best: number | null; level: number | null; hints: number; lastAt: string | null };

/** Counted from the tries themselves, so there is nothing to keep in step. */
export function progressOf(id: string, tries: Continuation[], helped: (c: Continuation) => boolean): Progress {
  const done = tries.filter((c) => c.challenge?.id === id && succeeded(c) !== null);
  const won = done.filter((c) => succeeded(c));
  const scores = done.map((c) => scoreFor(c.result!.result, c.player!)!);
  return {
    attempts: done.length,
    successes: won.length,
    unassisted: won.some((c) => !helped(c)),
    best: scores.length ? Math.max(...scores) : null,
    level: won.length ? Math.max(...won.map((c) => c.level)) : null,
    hints: done.reduce((n, c) => n + c.help.hints, 0),
    lastAt: done.map((c) => c.updatedAt).sort().at(-1) ?? null,
  };
}

/** Kinds that were tried at least twice and failed more often than not. */
export function weaknesses(tries: Continuation[]): { kind: Kind; failed: number; tried: number }[] {
  const out = new Map<Kind, { failed: number; tried: number }>();
  for (const c of tries) {
    const ok = succeeded(c);
    if (ok === null) continue;
    const row = out.get(c.challenge!.kind) ?? { failed: 0, tried: 0 };
    out.set(c.challenge!.kind, { failed: row.failed + (ok ? 0 : 1), tried: row.tried + 1 });
  }
  return [...out].map(([kind, r]) => ({ kind, ...r })).filter((r) => r.tried >= 2 && r.failed * 2 > r.tried).sort((a, b) => b.failed - a.failed);
}
