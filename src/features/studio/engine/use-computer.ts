import { useEffect, useRef, useState } from "react";
import type { Side } from "@/domain/game";
import { EngineAborted } from "@/features/analysis/engine/types";
import type { GetEngine } from "@/features/analysis/use-game-analysis";
import { messageOf } from "@/lib/utils";
import { movesTo } from "../gameplay/tree";
import type { Play } from "../gameplay/use-play";
import { levelOf } from "./levels";

/** The piece of the person lands first, and an instant answer would feel like a glitch. */
const PAUSE_MS = 450;

/**
 * Plays one side at the end of the game. Every change of position, side or level cancels the search, and an answer is only used for
 * the node it was asked about.
 */
export function useComputer({ play, side, level, getEngine }: { play: Play; side: Side | null; level: number; getEngine: GetEngine }) {
  const { tree, tip, last, over, dispatch } = play;
  const [failed, setFailed] = useState<{ tip: number; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const due = !!side && !over && last.turn === side;
  const wait = useRef(0);

  useEffect(() => {
    if (!due) return;
    const own = new AbortController();
    const asked = performance.now();
    const { skill, depth, moveTimeMs } = levelOf(level);
    void (async () => {
      try {
        const engine = await getEngine();
        const request = { startFen: tree.startFen, moves: [...tree.before, ...movesTo(tree, tip)], depth, moveTimeMs, multiPv: 1, skill, signal: own.signal };
        const { bestMove } = await engine.analyzePosition(request).catch((error) => {
          // A crashed engine starts again once by itself.
          if (own.signal.aborted || error instanceof EngineAborted) throw error;
          return engine.analyzePosition(request);
        });
        await new Promise<void>((done) => (wait.current = window.setTimeout(done, Math.max(0, PAUSE_MS - (performance.now() - asked)))));
        if (own.signal.aborted || !bestMove) return;
        setFailed(null);
        // Whoever looks at an earlier move is brought back to the game.
        dispatch({ type: "go", id: tip });
        dispatch({ type: "play", uci: bestMove, from: tip, main: true });
      } catch (error) {
        if (!own.signal.aborted && !(error instanceof EngineAborted)) setFailed({ tip, message: messageOf(error) });
      }
    })();
    return () => {
      own.abort();
      clearTimeout(wait.current);
    };
  }, [due, tree, tip, level, getEngine, dispatch, attempt]);

  const error = due && failed?.tip === tip ? failed.message : "";
  return { thinking: due && !error, error, retry: () => (setFailed(null), setAttempt((n) => n + 1)) };
}
