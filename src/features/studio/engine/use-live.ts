import { useEffect, useState } from "react";
import type { PositionEval } from "@/domain/evaluation";
import { terminalOf } from "@/domain/game";
import { EngineAborted } from "@/features/analysis/engine/types";
import type { GetEngine } from "@/features/analysis/use-game-analysis";
import { messageOf } from "@/lib/utils";
import { movesTo } from "../gameplay/tree";
import type { Play } from "../gameplay/use-play";

export type LiveSettings = { depth: number; moveTimeMs: number; lines: number };
export const QUICK = { depth: 12, moveTimeMs: 2000 };
export const STANDARD_LIVE = { depth: 18, moveTimeMs: 8000 };
/** A chosen depth may take longer, but never without an end. */
export const customDepth = (depth: number) => ({ depth, moveTimeMs: 60_000 });

type Result = { value: PositionEval; done: boolean };

/** Evaluates the position on the board at full strength while it is switched on. Finished positions are remembered until the page closes. */
export function useLive({ play, on, settings, getEngine }: { play: Play; on: boolean; settings: LiveSettings; getEngine: GetEngine }) {
  const { tree, at, spot } = play;
  const { depth, moveTimeMs, lines } = settings;
  const [results, setResults] = useState<ReadonlyMap<string, Result>>(new Map());
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const moves = [...tree.before, ...movesTo(tree, at)].join(" ");
  const key = `${depth}/${moveTimeMs}/${lines}|${tree.startFen}|${moves}`;
  const over = !!spot.ending;
  const known = results.get(key);
  const finished = !!known?.done;

  useEffect(() => {
    if (!on || over || finished) return;
    const own = new AbortController();
    const keep = (found: PositionEval["lines"], reached: number, done: boolean, reachedTarget = false) => {
      if (!own.signal.aborted) setResults((all) => new Map(all).set(key, { value: { ply: 0, depth: reached, reachedTarget, lines: found }, done }));
    };
    void (async () => {
      try {
        const engine = await getEngine();
        const result = await engine.analyzePosition({ startFen: tree.startFen, moves: moves ? moves.split(" ") : [], depth, moveTimeMs, multiPv: lines, signal: own.signal }, (p) => keep(p.lines, p.depth, false));
        keep(result.lines, result.depth, true, result.reachedTarget);
      } catch (e) {
        if (!own.signal.aborted && !(e instanceof EngineAborted)) setError({ key, message: messageOf(e) });
      }
    })();
    return () => own.abort();
  }, [on, over, finished, key, tree.startFen, moves, depth, moveTimeMs, lines, getEngine, attempt]);

  const terminal = over ? terminalOf(spot.fen) : null;
  const failed = on && error?.key === key ? error.message : "";
  const value: PositionEval | undefined = terminal ? { ply: 0, depth: 0, reachedTarget: true, lines: [], terminal } : on && !over ? known?.value : undefined;
  return { value, searching: on && !over && !finished && !failed, error: failed, retry: () => (setError(null), setAttempt((n) => n + 1)) };
}
export type Live = ReturnType<typeof useLive>;
