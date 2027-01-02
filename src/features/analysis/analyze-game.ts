import { positionsOf, terminalOf, type Game } from "@/domain/game";
import type { PositionEval } from "@/domain/evaluation";
import { assessMove, EVAL_VERSION, provisionalLoss, THRESHOLDS, type Assessment, type Verification } from "@/domain/scoring";
import { offersMaterial } from "@/domain/tactics";
import { EngineAborted, EngineFailure, type ChessEngine, type SearchRequest, type SearchResult } from "./engine/types";
import type { Profile } from "./profiles";

export type EvalCache = {
  get(key: string): Promise<SearchResult | undefined>;
  put(key: string, value: SearchResult): Promise<void>;
};

export type AnalysisStage = "positions" | "verifying";
export type AnalysisProgress = { stage: AnalysisStage; done: number; total: number; ply: number; evals: (PositionEval | undefined)[] };

export type GameAnalysis = {
  gameId: string;
  profile: Profile["id"];
  engineBuild: string;
  evalVersion: string;
  status: "complete" | "partial";
  evals: (PositionEval | undefined)[];
  verifications: Verification[];
  assessments: Assessment[];
  updatedAt: string;
};

/** Everything that can change a result is part of the key, so upgrading the engine or settings invalidates old entries. */
export function cacheKey(build: string, r: Pick<SearchRequest, "startFen" | "moves" | "depth" | "moveTimeMs" | "multiPv" | "searchMoves">): string {
  return [EVAL_VERSION, build, `d${r.depth}t${r.moveTimeMs}m${r.multiPv}`, r.searchMoves?.join(",") ?? "", r.startFen, r.moves.join(" ")].join("|");
}

/** Searches with cache lookup, one restart after an engine crash, and no caching of cancelled work. */
export async function cachedSearch(engine: ChessEngine, cache: EvalCache, request: SearchRequest): Promise<SearchResult> {
  const key = cacheKey(engine.build, request);
  const hit = await cache.get(key);
  if (hit) return hit;
  let result: SearchResult;
  try {
    result = await engine.analyzePosition(request);
  } catch (error) {
    if (!(error instanceof EngineFailure) || request.signal?.aborted) throw error;
    result = await engine.analyzePosition(request);
  }
  await cache.put(key, result);
  return result;
}

const toEval = (ply: number, r: SearchResult): PositionEval => ({ ply, depth: r.depth, reachedTarget: r.reachedTarget, lines: r.lines });

export function assessAll(game: Game, fens: string[], evals: (PositionEval | undefined)[], verifications: Verification[], inBook: (fen: string) => boolean): Assessment[] {
  const byPly = new Map(verifications.map((v) => [v.ply, v]));
  const out: Assessment[] = [];
  for (const move of game.moves) {
    const i = move.ply;
    out.push(
      assessMove({
        move,
        fenBefore: fens[i - 1],
        fenAfter: fens[i],
        before: evals[i - 1],
        after: evals[i],
        verification: byPly.get(i),
        inBook: inBook(fens[i]),
        previous: out.at(-1),
      }),
    );
  }
  return out;
}

export type AnalyzeOptions = {
  engine: ChessEngine;
  /** More engines that share the work. Losing one of them only makes the analysis slower. */
  helpers?: ChessEngine[];
  cache: EvalCache;
  game: Game;
  profile: Profile;
  signal: AbortSignal;
  inBook: (fen: string) => boolean;
  onProgress?: (progress: AnalysisProgress) => void;
};

/** Every engine takes the next item as soon as it is free. */
async function share<T>(engine: ChessEngine, helpers: ChessEngine[], signal: AbortSignal, items: T[], search: (engine: ChessEngine, item: T) => Promise<void>) {
  const left = [...items];
  const work = async (e: ChessEngine) => {
    while (left.length) {
      if (signal.aborted) throw new EngineAborted();
      const item = left.shift()!;
      try {
        await search(e, item);
      } catch (error) {
        if (e === engine || error instanceof EngineAborted) {
          left.length = 0;
          throw error;
        }
        // For example a phone without memory for one more engine. Its item goes back and it takes no more.
        left.unshift(item);
        return;
      }
    }
  };
  await Promise.all([engine, ...helpers].map(work));
  // A helper may have given its item back after the main engine ran out of work.
  await work(engine);
}

/**
 * Pass 1 searches every position once with a single line. Pass 2 returns to the moves that look like errors,
 * sacrifices or only-moves and searches the alternatives and the played move from the same root to the same budget.
 * Cancelling returns what is finished. Finished searches are cached, so running again continues from there.
 */
export async function analyzeGame(options: AnalyzeOptions): Promise<GameAnalysis> {
  const { engine, helpers = [], cache, game, profile, signal, inBook, onProgress } = options;
  const fens = positionsOf(game.startFen, game.moves);
  const ucis = game.moves.map((m) => m.uci);
  const evals: (PositionEval | undefined)[] = new Array(fens.length).fill(undefined);
  const verifications: Verification[] = [];
  let status: GameAnalysis["status"] = "complete";
  for (const e of [engine, ...helpers]) e.newGame();

  try {
    let done = 0;
    await share(engine, helpers, signal, [...fens.keys()], async (e, ply) => {
      const terminal = terminalOf(fens[ply]);
      evals[ply] = terminal
        ? { ply, depth: 0, reachedTarget: true, lines: [], terminal }
        : toEval(ply, await cachedSearch(e, cache, { startFen: game.startFen, moves: ucis.slice(0, ply), depth: profile.depth, moveTimeMs: profile.moveTimeMs, multiPv: 1, signal }));
      onProgress?.({ stage: "positions", done: ++done, total: fens.length, ply, evals: [...evals] });
    });

    const keys = keyPlies(game, fens, evals, inBook, profile.verify.max);
    done = 0;
    await share(engine, helpers, signal, keys, async (e, ply) => {
      const root = { startFen: game.startFen, moves: ucis.slice(0, ply - 1), depth: profile.verify.depth, moveTimeMs: profile.verify.moveTimeMs, signal };
      const top = await cachedSearch(e, cache, { ...root, multiPv: profile.verify.lines });
      const uci = ucis[ply - 1];
      const listed = top.lines.find((l) => l.pv[0] === uci);
      const played = listed ?? (await cachedSearch(e, cache, { ...root, multiPv: 1, searchMoves: [uci] })).lines[0];
      if (played && top.lines.length) verifications.push({ ply, depth: Math.min(top.depth, played.depth), lines: top.lines, played });
      onProgress?.({ stage: "verifying", done: ++done, total: keys.length, ply, evals: [...evals] });
    });
    // They finish in any order. Saved and shared results keep the order of the game.
    verifications.sort((a, b) => a.ply - b.ply);
  } catch (error) {
    if (!(error instanceof EngineAborted)) throw error;
    status = "partial";
  }

  return {
    gameId: game.id,
    profile: profile.id,
    engineBuild: engine.build,
    evalVersion: EVAL_VERSION,
    status,
    evals,
    verifications,
    assessments: assessAll(game, fens, evals, verifications, inBook),
    updatedAt: new Date().toISOString(),
  };
}

/** Largest possible errors first, then sacrifices and replies to errors that may deserve a stronger label. */
export function keyPlies(game: Game, fens: string[], evals: (PositionEval | undefined)[], inBook: (fen: string) => boolean, max: number): number[] {
  const losses = game.moves.map((m) => provisionalLoss(m, evals[m.ply - 1], evals[m.ply]));
  const errors = game.moves
    .filter((m) => (losses[m.ply - 1] ?? 0) >= THRESHOLDS.verify)
    .sort((a, b) => losses[b.ply - 1]! - losses[a.ply - 1]!)
    .map((m) => m.ply);
  const notable = game.moves
    .filter((m) => losses[m.ply - 1] !== null && losses[m.ply - 1]! <= THRESHOLDS.excellent && !inBook(fens[m.ply]) && !evals[m.ply]?.terminal)
    .filter((m) => (losses[m.ply - 2] ?? 0) >= THRESHOLDS.inaccuracy || offersMaterial(fens[m.ply - 1], m.uci))
    .map((m) => m.ply);
  return [...new Set([...errors, ...notable])].slice(0, max).sort((a, b) => a - b);
}

/** Best information available for a position: a deeper verification when there is one. */
export function evalAt(analysis: Pick<GameAnalysis, "evals" | "verifications"> | null, ply: number): PositionEval | undefined {
  const base = analysis?.evals[ply];
  const v = analysis?.verifications.find((x) => x.ply === ply + 1);
  return v && base && !base.terminal && v.lines[0].depth >= base.depth ? { ply, depth: v.lines[0].depth, reachedTarget: true, lines: v.lines } : base;
}
