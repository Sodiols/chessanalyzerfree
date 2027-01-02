import { useEffect, useMemo, useState } from "react";
import engineConfig from "@/config/engine.json";
import { EVAL_VERSION } from "@/domain/scoring";
import type { Game } from "@/domain/game";
import { analyzeGame, type GameAnalysis } from "@/features/analysis/analyze-game";
import { EngineAborted, type ChessEngine } from "@/features/analysis/engine/types";
import { STANDARD } from "@/features/analysis/profiles";
import { helperCount, useEngine } from "@/features/analysis/use-game-analysis";
import { loadBook } from "@/features/openings/book";
import { evalCache, type LocalStore } from "@/features/storage/store";
import { messageOf } from "@/lib/utils";
import { pairOf, type Pair } from "./compare";
import type { Continuation } from "./record";

export type Comparison = { pair: Pair; original?: GameAnalysis; mine?: GameAnalysis; /** 0 to 1, over both games. */ progress: number; error: string; retry: () => void };

/**
 * Both games through the same analysis: same depth, same second look, same rules. The stored analysis of the original is read and used
 * when it was made with today's settings. It is never written. The moves before the branch are in the search cache already.
 */
export function useComparison(c: Continuation, store: LocalStore | null, on: boolean): Comparison {
  const getEngine = useEngine();
  const key = `${c.id}|${c.tree.nodes.length}|${c.result?.result}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names everything the pair is made of
  const pair = useMemo(() => pairOf(c), [key]);
  const [state, setState] = useState<{ key: string; original?: GameAnalysis; mine?: GameAnalysis; progress: number; error: string }>({ key: "", progress: 0, error: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!on || !store) return;
    const own = new AbortController();
    let helpers: ChessEngine[] = [];
    const set = (part: Partial<typeof state>) => !own.signal.aborted && setState((s) => ({ ...(s.key === key ? s : { progress: 0, error: "" }), ...part, key }));
    void (async () => {
      try {
        set({ error: "" });
        const stored = await store.get("analyses", c.original.gameId);
        const usable = stored?.status === "complete" && stored.profile === STANDARD.id && stored.evalVersion === EVAL_VERSION && stored.engineBuild === engineConfig.build && stored.assessments.length === pair.original.moves.length;
        if (usable) set({ original: stored });
        const [engine, book] = await Promise.all([getEngine(), loadBook()]);
        if (own.signal.aborted) return;
        const { StockfishEngine } = await import("@/features/analysis/engine/stockfish");
        helpers = Array.from({ length: helperCount() }, () => new StockfishEngine());
        const run = (game: Game, from: number, share: number) =>
          analyzeGame({ engine, helpers, cache: evalCache(store), game, profile: STANDARD, signal: own.signal, inBook: book.has, onProgress: (p) => set({ progress: from + share * ((p.done / p.total + (p.stage === "verifying" ? 1 : 0)) / 2) }) });
        const mine = await run(pair.mine, 0, usable ? 1 : 0.5);
        if (mine.status === "complete") set({ mine });
        if (!usable) {
          const original = await run(pair.original, 0.5, 0.5);
          if (original.status === "complete") set({ original });
        }
      } catch (e) {
        if (!(e instanceof EngineAborted)) set({ error: messageOf(e) });
      } finally {
        for (const h of helpers) h.dispose();
      }
    })();
    return () => {
      own.abort();
      for (const h of helpers) h.dispose();
    };
  }, [on, store, key, pair, c.original.gameId, getEngine, attempt]);

  const own = state.key === key ? state : { progress: 0, error: "" };
  return { pair, ...own, retry: () => setAttempt((n) => n + 1) };
}
