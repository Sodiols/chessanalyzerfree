import { useMemo, useReducer } from "react";
import { opposite, turnOf, type Side } from "@/domain/game";
import type { Action } from "@/features/analysis/use-position";
import { addMove, childrenOf, cut, newTree, originFen, parentOf, pathTo, promoteLine, spotAt, tipOf, type Ending, type GameTree } from "./tree";

/** What one step of undo brings back. Looking at an earlier move is not a step. */
type Saved = { tree: GameTree; at: number; /** Set by a person: resigning or claiming a draw. Rules end a game by themselves. */ end: Ending | null };
export type PlayState = Saved & { past: Saved[]; future: Saved[]; action: Action; /** Counts the entrances of a badge. */ cue: number };
export type PlayAction =
  | { type: "play"; uci: string; landed?: boolean; /** Only when this node is still on the board. */ from?: number; /** Replaces the main line from here. */ main?: boolean }
  | { type: "line"; moves: string[] }
  /** `until` goes on to the previous turn of that side, which takes the reply of the computer back as well. */
  | { type: "undo" | "redo"; until?: Side }
  | { type: "go"; id: number }
  | { type: "step"; by: 1 | -1; quick?: boolean }
  | { type: "edge"; end: boolean }
  | { type: "end"; ending: Ending }
  | { type: "promote" | "cut"; id: number }
  | { type: "restart" }
  | { type: "load"; tree: GameTree; at?: number; end?: Ending | null };

/** Whose turn it is at a node, without playing the game through. */
export const turnAt = (tree: GameTree, id: number): Side => {
  const start = turnOf(originFen(tree));
  return pathTo(tree, id).length % 2 ? opposite(start) : start;
};
const saved = ({ tree, at, end }: PlayState): Saved => ({ tree, at, end });

/** A game that was opened again can be taken back move by move, like one that was never closed. */
function rebuildPast(tree: GameTree): Saved[] {
  return pathTo(tree, tipOf(tree)).map((id) => ({ tree: cut(tree, id), at: parentOf(tree, id), end: null }));
}
export const startPlay = (tree: GameTree, at = tipOf(tree), end: Ending | null = null): PlayState => ({ tree, at, end, past: rebuildPast(tree), future: [], action: { kind: "none" }, cue: 0 });

export function playReducer(s: PlayState, a: PlayAction): PlayState {
  const look = (at: number, action: Action): PlayState => (at === s.at ? s : { ...s, at, action, cue: action.kind === "forward" ? s.cue + 1 : s.cue });
  switch (a.type) {
    case "play": {
      if (a.from !== undefined && a.from !== s.at) return s;
      if ((s.end && s.at === tipOf(s.tree)) || spotAt(s.tree, s.at).ending) return s;
      const added = addMove(s.tree, s.at, a.uci, a.main);
      if (!added) return s;
      const action: Action = { kind: "forward", landed: a.landed };
      // Playing the move that is already there only walks along.
      if (added.tree === s.tree) return look(added.id, action);
      return { tree: added.tree, at: added.id, end: a.main ? null : s.end, past: [...s.past, saved(s)], future: [], action, cue: s.cue + 1 };
    }
    case "line": {
      let { tree } = s;
      let at = s.at;
      let first = 0;
      for (const uci of a.moves) {
        const added = addMove(tree, at, uci);
        if (!added) break;
        tree = added.tree;
        at = added.id;
        first ||= added.id;
      }
      if (!first) return s;
      return { ...s, tree, at: first, ...(tree !== s.tree && { past: [...s.past, saved(s)], future: [] }), action: { kind: "forward" }, cue: s.cue + 1 };
    }
    case "undo":
    case "redo": {
      const from = a.type === "undo" ? [...s.past] : [...s.future];
      const to = a.type === "undo" ? [...s.future] : [...s.past];
      let now = saved(s);
      if (!from.length) return s;
      do {
        to.push(now);
        now = from.pop()!;
      } while (a.until && from.length && turnAt(now.tree, now.at) !== a.until);
      return { ...s, ...now, past: a.type === "undo" ? from : to, future: a.type === "undo" ? to : from, action: { kind: "back" } };
    }
    case "go":
      return look(a.id, { kind: a.id && parentOf(s.tree, a.id) === s.at ? "forward" : "back" });
    case "step":
      if (a.by < 0) return s.at ? look(parentOf(s.tree, s.at), { kind: "back" }) : s;
      return childrenOf(s.tree, s.at)[0] ? look(childrenOf(s.tree, s.at)[0], { kind: a.quick ? "quick" : "forward" }) : s;
    case "edge":
      return look(a.end ? tipOf(s.tree, s.at) : 0, { kind: a.end ? "forward" : "back" });
    case "end":
      return s.end ? s : { ...s, at: tipOf(s.tree), end: a.ending, past: [...s.past, saved(s)], future: [], action: { kind: "end" }, cue: s.cue };
    case "promote":
      return { ...s, tree: promoteLine(s.tree, a.id), past: [...s.past, saved(s)], future: [], action: { kind: "none" } };
    case "cut": {
      const inside = pathTo(s.tree, s.at).includes(a.id);
      return { ...s, tree: cut(s.tree, a.id), at: inside ? parentOf(s.tree, a.id) : s.at, past: [...s.past, saved(s)], future: [], action: { kind: "none" } };
    }
    case "restart":
      // Undo brings the old game back.
      return { ...startPlay(newTree(s.tree.startFen, s.tree.before)), past: [...s.past, saved(s)], cue: s.cue };
    case "load":
      return { ...startPlay(a.tree, a.at, a.end), cue: s.cue };
  }
}

/** One game on the board: the tree, where the person is looking, and what the rules say about it. */
export function usePlay(tree: GameTree, at?: number, end?: Ending | null) {
  const [state, dispatch] = useReducer(playReducer, null, () => startPlay(tree, at, end));
  const tip = useMemo(() => tipOf(state.tree), [state.tree]);
  const spot = useMemo(() => spotAt(state.tree, state.at), [state.tree, state.at]);
  const last = useMemo(() => spotAt(state.tree, tip), [state.tree, tip]);
  return { ...state, dispatch, tip, spot, /** How the game itself ended, wherever the person is looking. */ over: state.end ?? last.ending, last };
}
export type Play = ReturnType<typeof usePlay>;
