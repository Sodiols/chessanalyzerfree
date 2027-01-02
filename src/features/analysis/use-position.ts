import { useCallback, useEffect, useMemo, useState } from "react";
import { positionsOf, type Game } from "@/domain/game";

/** A side line leaves the recorded game at `fromPly`. The recorded game itself never changes, and `ply` keeps the move the person came from. */
export type SideLine = { fromPly: number; moves: string[]; index: number };
/**
 * What the person just did, which decides what is heard and whether the badge makes an entrance. A new object for every action,
 * so a rerender, a resize or an engine result never looks like one. `quick` is a held key: the board keeps up and nothing plays.
 */
export type Action = { kind: "none" | "forward" | "back" | "start" | "line" | "quick" | "replay" | "end"; landed?: boolean };
/** `cue` counts the entrances. `playing` lasts until the person does anything else. */
type State = { ply: number; line: SideLine | null; cue: number; action: Action; playing?: boolean };

const leave = (s: State): State => (s.line ? { ply: s.ply, line: null, cue: s.cue, action: { kind: "back" } } : s);
const arrive = (s: State, ply: number, action: Action = { kind: "forward" }): State => ({ ply, line: null, cue: s.cue + 1, action });
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

export function usePosition(game: Game, initialPly = 0) {
  const mainFens = useMemo(() => positionsOf(game.startFen, game.moves), [game]);
  const last = game.moves.length;
  const [state, setState] = useState<State>({ ply: clamp(initialPly, last), line: null, cue: 0, action: { kind: "none" } });
  const { ply, line, cue, action, playing = false } = state;

  const lineFens = useMemo(() => line && positionsOf(mainFens[line.fromPly], line.moves.map((uci) => ({ uci }))), [mainFens, line]);
  const fen = line && lineFens ? lineFens[line.index] : mainFens[ply];
  const lastMove = line && line.index > 0 ? line.moves[line.index - 1] : game.moves[(line ? line.fromPly : ply) - 1]?.uci;
  const history = useMemo(
    () => [...game.moves.slice(0, line ? line.fromPly : ply).map((m) => m.uci), ...(line ? line.moves.slice(0, line.index) : [])],
    [game, ply, line],
  );

  /** The position the last move was played from. */
  const fenBefore = line && lineFens && line.index > 0 ? lineFens[line.index - 1] : mainFens[Math.max(0, (line ? line.fromPly : ply) - 1)];

  const go = useCallback((to: number) => setState((s) => (clamp(to, last) === s.ply ? leave(s) : arrive(s, clamp(to, last)))), [last]);
  const step = useCallback(
    (by: number, quick = false) =>
      setState((s) => {
        if (!s.line) {
          const ply = clamp(s.ply + by, last);
          if (ply === s.ply) return s.playing ? { ...s, playing: false } : s;
          if (quick) return { ply, line: null, cue: s.cue, action: { kind: "quick" } };
          return by > 0 ? arrive(s, ply) : { ply, line: null, cue: s.cue, action: { kind: "back" } };
        }
        const index = s.line.index + by;
        // Stepping back past the start of a side line returns to the recorded game.
        if (index < 0) return { ...leave(s), ply: s.line.fromPly };
        if (index > s.line.moves.length) return s;
        return { ...s, line: { ...s.line, index }, action: { kind: quick ? "quick" : by > 0 ? "line" : "back" } };
      }),
    [last],
  );
  const edge = useCallback(
    (end: boolean) =>
      setState((s) => {
        if (s.line) return { ...s, line: { ...s.line, index: end ? s.line.moves.length : 0 }, action: { kind: end ? "line" : "back" } };
        if (s.ply === (end ? last : 0)) return s.playing ? { ...s, playing: false } : s;
        return end ? arrive(s, last) : { ply: 0, line: null, cue: s.cue, action: { kind: "start" } };
      }),
    [last],
  );
  const openLine = useCallback((fromPly: number, moves: string[], index = 1) => setState((s) => ({ ply: s.ply, cue: s.cue, line: { fromPly, moves, index: clamp(index, moves.length) }, action: { kind: "line" } })), []);
  const exitLine = useCallback(() => setState(leave), []);
  const replay = useCallback(() => setState((s) => arrive(s, s.ply, { kind: "replay", landed: true })), []);
  const play = useCallback(
    (uci: string, landed = false) =>
      setState((s) => {
        const action: Action = { kind: "line", landed };
        if (!s.line) {
          if (game.moves[s.ply]?.uci === uci) return arrive(s, s.ply + 1, { kind: "forward", landed });
          return { ply: s.ply, cue: s.cue, line: { fromPly: s.ply, moves: [uci], index: 1 }, action };
        }
        const { fromPly, moves, index } = s.line;
        if (moves[index] === uci) return { ...s, line: { ...s.line, index: index + 1 }, action };
        return { ...s, line: { fromPly, moves: [...moves.slice(0, index), uci], index: index + 1 }, action };
      }),
    [game],
  );
  /** One move of automatic playback. It stops by itself at the end. */
  const advance = useCallback(() => setState((s) => (!s.playing || s.ply >= last ? { ...s, playing: false } : { ...arrive(s, s.ply + 1), playing: s.ply + 1 < last })), [last]);
  const togglePlay = useCallback(
    () => setState((s) => (s.playing ? { ...s, playing: false } : s.ply >= last ? { ply: 0, line: null, cue: s.cue, action: { kind: "start" }, playing: last > 0 } : { ...arrive(s, s.ply + 1), playing: s.ply + 1 < last })),
    [last],
  );

  return { ply, line, cue, action, playing, fen, fenBefore, lastMove, history, mainFens, last, go, step, edge, play, openLine, exitLine, replay, advance, togglePlay };
}
export type Position = ReturnType<typeof usePosition>;

const IGNORED = "input, textarea, select, [contenteditable=true], [role=tablist], [role=dialog]";

export function useBoardKeys(position: Pick<Position, "step" | "edge" | "exitLine">, flip: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element | null)?.closest?.(IGNORED)) return;
      const action = {
        ArrowLeft: () => position.step(-1),
        ArrowRight: () => position.step(1, e.repeat),
        Home: () => position.edge(false),
        End: () => position.edge(true),
        Escape: position.exitLine,
        f: flip,
      }[e.key];
      if (!action) return;
      if (e.key !== "Escape") e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [position, flip]);
}
