import { useCallback, useEffect, useRef, useState } from "react";
import engineConfig from "@/config/engine.json";
import type { Game } from "@/domain/game";
import { EVAL_VERSION } from "@/domain/scoring";
import { loadBook } from "@/features/openings/book";
import { evalCache, MAX_CACHED_EVALS, type LocalStore } from "@/features/storage/store";
import { messageOf } from "@/lib/utils";
import { analyzeGame, type AnalysisProgress, type GameAnalysis } from "./analyze-game";
import type { ChessEngine } from "./engine/types";
import { STANDARD } from "./profiles";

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

/** Engines beside the main one: about one for every real core, which leaves the other threads to the page. */
export function helperCount(): number {
  const { hardwareConcurrency = 2, deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number };
  return Math.max(1, Math.min(deviceMemory < 4 ? 2 : 6, Math.floor(hardwareConcurrency / 2))) - 1;
}

type Run = { startedAt: number; /** When the key moves began to be confirmed. */ confirmingAt?: number; progress: AnalysisProgress | null };

/** Opening a game is enough: the analysis starts, or continues, by itself. */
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
    async () => {
      controller.current?.abort();
      const own = (controller.current = new AbortController());
      const active = () => controller.current === own;
      setError("");
      setRun({ startedAt: Date.now(), progress: null });
      let helpers: ChessEngine[] = [];
      try {
        const [engine, book] = await Promise.all([getEngine(), loadBook()]);
        if (own.signal.aborted) return;
        const { StockfishEngine } = await import("./engine/stockfish");
        helpers = Array.from({ length: helperCount() }, () => new StockfishEngine());
        const result = await analyzeGame({
          engine,
          helpers,
          cache: evalCache(store),
          game,
          profile: STANDARD,
          signal: own.signal,
          inBook: book.has,
          onProgress: (progress) => active() && setRun((r) => r && { ...r, progress, confirmingAt: r.confirmingAt ?? (progress.stage === "verifying" ? Date.now() : undefined) }),
        });
        // A cancelled run keeps its finished searches in the cache, and never replaces a complete result.
        const previous = await store.get("analyses", game.id);
        if (result.status === "partial" && previous?.status === "complete") return;
        // Someone who left early finds the finished searches in the cache, and no half-empty report.
        if (result.status === "complete" || (active() && result.evals.some(Boolean))) await store.put("analyses", result);
        if (active()) setAnalysis(result);
        await store.trimEvals(MAX_CACHED_EVALS);
      } catch (e) {
        if (active()) setError(messageOf(e));
      } finally {
        for (const h of helpers) h.dispose();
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
  const done = analysis?.status === "complete" && analysis.profile === STANDARD.id && !outdated;

  // Once per opened game. Cancelling, a failure or choosing a side never starts it again.
  const begun = useRef(false);
  useEffect(() => {
    if (!loaded || done || begun.current) return;
    begun.current = true;
    void start();
  }, [loaded, done, start]);

  return { analysis, loaded, run, error, start, cancel, outdated, done };
}
export type AnalysisState = ReturnType<typeof useGameAnalysis>;
