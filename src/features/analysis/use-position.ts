import { useCallback, useEffect, useMemo, useState } from "react";
import { positionsOf, type Game } from "@/domain/game";

/** A side line leaves the recorded game at `fromPly`. The recorded game itself never changes. */
export type SideLine = { fromPly: number; moves: string[]; index: number };
type State = { ply: number; line: SideLine | null };

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

export function usePosition(game: Game, initialPly = 0) {
  const mainFens = useMemo(() => positionsOf(game.startFen, game.moves), [game]);
  const last = game.moves.length;
  const [state, setState] = useState<State>({ ply: clamp(initialPly, last), line: null });
  const { ply, line } = state;

  const lineFens = useMemo(() => line && positionsOf(mainFens[line.fromPly], line.moves.map((uci) => ({ uci }))), [mainFens, line]);
  const fen = line && lineFens ? lineFens[line.index] : mainFens[ply];
  const lastMove = line && line.index > 0 ? line.moves[line.index - 1] : game.moves[(line ? line.fromPly : ply) - 1]?.uci;
  const history = useMemo(
    () => [...game.moves.slice(0, line ? line.fromPly : ply).map((m) => m.uci), ...(line ? line.moves.slice(0, line.index) : [])],
    [game, ply, line],
  );

  const go = useCallback((to: number) => setState({ ply: clamp(to, last), line: null }), [last]);
  const step = useCallback(
    (by: number) =>
      setState((s) => {
        if (!s.line) return { ply: clamp(s.ply + by, last), line: null };
        const index = s.line.index + by;
        // Stepping back past the start of a side line returns to the recorded game.
        if (index < 0) return { ply: s.line.fromPly, line: null };
        return { ...s, line: { ...s.line, index: Math.min(index, s.line.moves.length) } };
      }),
    [last],
  );
  const edge = useCallback(
    (end: boolean) => setState((s) => (s.line ? { ...s, line: { ...s.line, index: end ? s.line.moves.length : 0 } } : { ply: end ? last : 0, line: null })),
    [last],
  );
  const openLine = useCallback((fromPly: number, moves: string[], index = 1) => setState({ ply: fromPly, line: { fromPly, moves, index: clamp(index, moves.length) } }), []);
  const exitLine = useCallback(() => setState((s) => (s.line ? { ply: s.line.fromPly, line: null } : s)), []);
  const play = useCallback(
    (uci: string) =>
      setState((s) => {
        if (!s.line) {
          if (game.moves[s.ply]?.uci === uci) return { ply: s.ply + 1, line: null };
          return { ply: s.ply, line: { fromPly: s.ply, moves: [uci], index: 1 } };
        }
        const { fromPly, moves, index } = s.line;
        if (moves[index] === uci) return { ...s, line: { ...s.line, index: index + 1 } };
        return { ...s, line: { fromPly, moves: [...moves.slice(0, index), uci], index: index + 1 } };
      }),
    [game],
  );

  return { ply, line, fen, lastMove, history, mainFens, last, go, step, edge, play, openLine, exitLine };
}
export type Position = ReturnType<typeof usePosition>;

const IGNORED = "input, textarea, select, [contenteditable=true], [role=tablist], [role=dialog]";

export function useBoardKeys(position: Pick<Position, "step" | "edge" | "exitLine">, flip: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element | null)?.closest?.(IGNORED)) return;
      const action = {
        ArrowLeft: () => position.step(-1),
        ArrowRight: () => position.step(1),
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
