import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Badge } from "@/components/board-badge";
import type { Side } from "@/domain/game";
import { EngineAborted } from "@/features/analysis/engine/types";
import { useEngine } from "@/features/analysis/use-game-analysis";
import { sounds } from "@/features/sound/manager";
import { pieceSound, plan, resultSound } from "@/features/sound/plan";
import type { LocalStore } from "@/features/storage/store";
import { useMedia } from "@/lib/use-media";
import { messageOf } from "@/lib/utils";
import { useComputer } from "../engine/use-computer";
import { useFeedback, type Mark } from "../engine/use-feedback";
import { STANDARD_LIVE, useLive, type LiveSettings } from "../engine/use-live";
import { movesTo } from "./tree";
import type { Play } from "./use-play";

type Options = {
  play: Play;
  store: LocalStore | null;
  /** The side of the person against the computer. Null when one person moves both. */
  player: Side | null;
  level: number;
  evaluate: boolean;
  feedback: boolean;
  settings?: LiveSettings;
};
const ONE_LINE: LiveSettings = { ...STANDARD_LIVE, lines: 1 };

/**
 * Everything that happens around a board where a game is played: the computer, the evaluation, the verdicts, hints and sound. Position
 * Studio and continued games share it. Whatever is switched off is neither computed nor heard.
 */
export function usePractice({ play, store, player, level, evaluate, feedback: judging, settings = ONE_LINE }: Options) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const engine = useEngine();
  // Verdicts on moves already played get an engine of their own, so they never hold up the computer or the evaluation.
  const judge = useEngine();
  const computer = useComputer({ play, side: player && (player === "w" ? "b" : "w"), level, getEngine: engine });
  const live = useLive({ play, on: evaluate && !computer.thinking, settings, getEngine: engine });
  const feedback = useFeedback({ play, on: judging, store, getEngine: judge });
  const hint = useHint(play, live.value?.lines[0]?.pv[0], engine);
  const mark = feedback.markOf(play.at);
  usePracticeSound({ play, mark, late: feedback.cue, player, still });
  const badge: Badge = { label: mark?.assessment.label ?? undefined, cue: play.cue + feedback.cue, landed: play.action.landed };
  /** Only at the end of the game and only on the own turn. Alone, every position can be played from. */
  const mayMove = !play.spot.ending && !(play.over && play.at === play.tip) && (!player || (play.at === play.tip && play.spot.turn === player));
  const { dispatch } = play;
  const move = useCallback((uci: string, landed = false) => dispatch({ type: "play", uci, landed, main: !!player }), [dispatch, player]);
  return { computer, live, feedback, hint, mark, badge, move: mayMove ? move : undefined };
}
export type Practice = ReturnType<typeof usePractice>;

/** First the piece, then the move. Asked of the full-strength engine, whatever the level of the computer. */
function useHint(play: Play, known: string | undefined, getEngine: () => Promise<import("@/features/analysis/engine/types").ChessEngine>) {
  const { tree, at } = play;
  const key = `${at}|${movesTo(tree, at).join(" ")}`;
  const [hint, setHint] = useState<{ key: string; uci?: string; stage: 0 | 1 | 2; error?: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [key]);
  const current = hint?.key === key ? hint : null;
  const ask = async (stage: 1 | 2 = current?.uci ? 2 : 1) => {
    const uci = current?.uci ?? known;
    sounds.play([{ sound: "hint", at: 0 }]);
    if (uci) return setHint({ key, uci, stage });
    controller.current?.abort();
    const own = (controller.current = new AbortController());
    setHint({ key, stage: 0 });
    try {
      const { bestMove } = await (await getEngine()).analyzePosition({ startFen: tree.startFen, moves: [...tree.before, ...movesTo(tree, at)], depth: 16, moveTimeMs: 2500, multiPv: 1, signal: own.signal });
      if (!own.signal.aborted && bestMove) setHint({ key, uci: bestMove, stage });
    } catch (e) {
      if (!own.signal.aborted && !(e instanceof EngineAborted)) setHint({ key, stage: 0, error: messageOf(e) });
    }
  };
  return { ask, busy: !!current && !current.uci && !current.error, error: current?.error, piece: current?.stage === 1 ? current.uci?.slice(0, 2) : undefined, move: current?.stage === 2 ? current.uci : undefined };
}

/** Answers to what was done on the board. Undo, jumps and setting up again stay silent. */
function usePracticeSound({ play, mark, late, player, still }: { play: Play; mark?: Mark; late: number; player: Side | null; still: boolean }) {
  const { action, spot, over, at, tip } = play;
  const heard = useRef({ action, late });
  const label = mark?.assessment.label ?? undefined;
  const missed = !!mark?.assessment.missedOpportunity;
  const ended = useMemo(
    () => (over && at === tip ? resultSound({ result: over.result, termination: over.by, playerSide: player ?? undefined, completion: "finished" }, { mate: over.by === "checkmate", stalemate: over.by === "stalemate" }) : null),
    [over, at, tip, player],
  );
  useEffect(() => {
    sounds.prepare("board", "marks", "results", "hint");
    return sounds.cancel;
  }, []);
  useEffect(() => {
    const before = heard.current;
    heard.current = { action, late };
    const landed = !!action.landed;
    if (before.action !== action) {
      if (action.kind === "forward" && spot.lastMove) sounds.play(plan({ piece: pieceSound(spot.fenBefore, spot.lastMove), label, missed, result: ended, landed, still }));
      else if (action.kind === "end") sounds.play(plan({ piece: null, result: ended, landed: true, still }));
      else if (action.kind === "quick") sounds.cancel();
    } else if (before.late !== late && label) sounds.play(plan({ piece: null, label, missed, landed, still }));
  }, [action, late, spot, label, missed, ended, still]);
}
