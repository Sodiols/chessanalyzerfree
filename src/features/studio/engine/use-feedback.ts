import { useEffect, useMemo, useRef, useState } from "react";
import type { PositionEval } from "@/domain/evaluation";
import { positionsOf } from "@/domain/game";
import type { Assessment } from "@/domain/scoring";
import { analyzeGame, evalAt, type AnalysisProgress } from "@/features/analysis/analyze-game";
import { EngineAborted, type ChessEngine } from "@/features/analysis/engine/types";
import { STANDARD } from "@/features/analysis/profiles";
import { helperCount, type GetEngine } from "@/features/analysis/use-game-analysis";
import { loadBook } from "@/features/openings/book";
import { evalCache, type LocalStore } from "@/features/storage/store";
import { messageOf } from "@/lib/utils";
import { movesTo, pathTo, tipOf, wholeGame, type GameTree } from "../gameplay/tree";
import type { Play } from "../gameplay/use-play";

/** What the analysis found out about one move, and the position after it. */
export type Mark = { assessment: Assessment; fenBefore: string; value?: PositionEval };
type Found = { root: string; marks: ReadonlyMap<string, Mark>; /** The position before the first move. */ start?: PositionEval; /** Goes up when the move on the board gets its badge. */ cue: number };

/** A move is the same one only with the same moves before it. */
export const markKey = (tree: GameTree, id: number) => movesTo(tree, id).join(" ");
const rootOf = (tree: GameTree) => `${tree.startFen}|${tree.before.join(" ")}`;
/** With more new positions than this, more engines share the work, as in the analyzer. */
const FEW = 6;

/**
 * Judges the moves of the line on the board with the analysis of the analyzer: same depth, same second look, same rules. Only a
 * finished run hands out labels, so none of them is a guess. Earlier searches come from the cache, so one more move is quick.
 */
export function useFeedback({ play, on, store, getEngine }: { play: Play; on: boolean; store: LocalStore | null; getEngine: GetEngine }) {
  const { tree, at } = play;
  const end = tipOf(tree, at);
  const line = useMemo(() => pathTo(tree, end), [tree, end]);
  const root = rootOf(tree);
  const [found, setFound] = useState<Found>({ root, marks: new Map(), cue: 0 });
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const marks = found.root === root ? found.marks : NONE;
  const fresh = line.filter((id) => !marks.has(markKey(tree, id))).length;
  const lineKey = markKey(tree, end);
  const looking = useRef("");
  useEffect(() => {
    looking.current = markKey(tree, at);
  }, [tree, at]);

  useEffect(() => {
    if (!on || !store || !fresh) return;
    const own = new AbortController();
    const game = wholeGame(tree, end);
    const known = tree.before.length;
    let helpers: ChessEngine[] = [];
    void (async () => {
      try {
        const [engine, book] = await Promise.all([getEngine(), loadBook()]);
        if (own.signal.aborted) return;
        if (fresh > FEW) {
          const { StockfishEngine } = await import("@/features/analysis/engine/stockfish");
          helpers = Array.from({ length: helperCount() }, () => new StockfishEngine());
        }
        const result = await analyzeGame({ engine, helpers, cache: evalCache(store), game, profile: STANDARD, signal: own.signal, inBook: book.has, onProgress: (p) => !own.signal.aborted && setProgress(p) });
        if (own.signal.aborted || result.status !== "complete") return;
        const fens = positionsOf(game.startFen, game.moves);
        setFound((f) => {
          const next = new Map(f.root === root ? f.marks : []);
          for (const a of result.assessments) if (a.ply > known) next.set(game.moves.slice(known, a.ply).map((m) => m.uci).join(" "), { assessment: a, fenBefore: fens[a.ply - 1], value: evalAt(result, a.ply) });
          const arrived = !f.marks.has(looking.current) && next.has(looking.current);
          return { root, marks: next, start: evalAt(result, known), cue: f.cue + (arrived ? 1 : 0) };
        });
        setError("");
      } catch (e) {
        if (!own.signal.aborted && !(e instanceof EngineAborted)) setError(messageOf(e));
      } finally {
        for (const h of helpers) h.dispose();
        if (!own.signal.aborted) setProgress(null);
      }
    })();
    return () => {
      own.abort();
      for (const h of helpers) h.dispose();
      setProgress(null);
    };
    // The tree changes with every variation. The line itself is what counts, and `lineKey` names it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, store, root, lineKey, !fresh, getEngine, attempt]);

  return {
    /** Nothing while it is switched off, even for moves that were judged before. */
    markOf: (id: number): Mark | undefined => (on && id ? marks.get(markKey(tree, id)) : undefined),
    start: found.root === root ? found.start : undefined,
    cue: found.cue,
    line,
    progress: on && fresh ? progress : null,
    running: on && !!store && fresh > 0 && !error,
    error: on && fresh ? error : "",
    retry: () => (setError(""), setAttempt((n) => n + 1)),
  };
}
const NONE: ReadonlyMap<string, Mark> = new Map();
export type Feedback = ReturnType<typeof useFeedback>;
