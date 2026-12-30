import { useCallback, useEffect, useRef, useState } from "react";
import engineConfig from "@/config/engine.json";
import type { Game } from "@/domain/game";
import { EVAL_VERSION } from "@/domain/scoring";
import { loadBook } from "@/features/openings/book";
import { evalCache, MAX_CACHED_EVALS, type LocalStore } from "@/features/storage/store";
import { messageOf } from "@/lib/utils";
import { analyzeGame, type AnalysisProgress, type GameAnalysis } from "./analyze-game";
import type { ChessEngine } from "./engine/types";
import { PROFILES, type ProfileId } from "./profiles";

/** One engine per mounted screen, created on first use and shut down on leaving. */
export function useEngine() {
  const ref = useRef<ChessEngine | null>(null);
  useEffect(
    () => () => {
      ref.current?.dispose();
      ref.current = null;
    },
    [],
  );
  return useCallback(async () => {
    const { StockfishEngine } = await import("./engine/stockfish");
    return (ref.current ??= new StockfishEngine());
  }, []);
}
export type GetEngine = ReturnType<typeof useEngine>;

type Run = { startedAt: number; profile: ProfileId; progress: AnalysisProgress | null };

export function useGameAnalysis(game: Game, store: LocalStore, getEngine: GetEngine) {
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);

  // Loading a stored result and cancelling on game change are one lifecycle.
  useEffect(() => {
    let current = true;
    void store
      .get("analyses", game.id)
      .then((stored) => current && setAnalysis(stored ?? null))
      .catch(() => {})
      .finally(() => current && setLoaded(true));
    return () => {
      current = false;
      controller.current?.abort();
      controller.current = null;
    };
  }, [game.id, store]);

  const start = useCallback(
    async (profile: ProfileId) => {
      controller.current?.abort();
      const own = (controller.current = new AbortController());
      const active = () => controller.current === own;
      setError("");
      setRun({ startedAt: Date.now(), profile, progress: null });
      try {
        const [engine, book] = await Promise.all([getEngine(), loadBook()]);
        const result = await analyzeGame({
          engine,
          cache: evalCache(store),
          game,
          profile: PROFILES[profile],
          signal: own.signal,
          inBook: book.has,
          onProgress: (progress) => active() && setRun((r) => r && { ...r, progress }),
        });
        // A cancelled run keeps its finished searches in the cache, and never replaces a complete result.
        const previous = await store.get("analyses", game.id);
        if (result.status === "partial" && previous?.status === "complete") return;
        if (result.evals.some(Boolean)) await store.put("analyses", result);
        if (active()) setAnalysis(result);
        await store.trimEvals(MAX_CACHED_EVALS);
      } catch (e) {
        if (active()) setError(messageOf(e));
      } finally {
        if (active()) {
          controller.current = null;
          setRun(null);
        }
      }
    },
    [game, store, getEngine],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);
  const outdated = !!analysis && (analysis.evalVersion !== EVAL_VERSION || analysis.engineBuild !== engineConfig.build);
  return { analysis, loaded, run, error, start, cancel, outdated };
}
export type AnalysisState = ReturnType<typeof useGameAnalysis>;
