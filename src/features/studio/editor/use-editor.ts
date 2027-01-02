import { useCallback, useReducer } from "react";
import { EMPTY, type Draft } from "./draft";

type State = { draft: Draft; past: Draft[]; future: Draft[]; /** Steps with the same group in a row count as one, such as typing a number. */ group?: string };
type Action = { type: "edit"; change: (draft: Draft) => Draft; group?: string } | { type: "undo" } | { type: "redo" };
const MAX_STEPS = 300;

export function editReducer(s: State, a: Action): State {
  if (a.type === "undo") return s.past.length ? { draft: s.past.at(-1)!, past: s.past.slice(0, -1), future: [s.draft, ...s.future] } : s;
  if (a.type === "redo") return s.future.length ? { draft: s.future[0], past: [...s.past, s.draft], future: s.future.slice(1) } : s;
  const draft = a.change(s.draft);
  if (draft === s.draft) return s;
  return { draft, past: a.group && a.group === s.group ? s.past : [...s.past.slice(1 - MAX_STEPS), s.draft], future: [], group: a.group };
}

/** The position being built, and every step that led to it. */
export function useEditor() {
  const [state, dispatch] = useReducer(editReducer, { draft: EMPTY, past: [], future: [] });
  const edit = useCallback((change: (draft: Draft) => Draft, group?: string) => dispatch({ type: "edit", change, group }), []);
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);
  return { draft: state.draft, canUndo: state.past.length > 0, canRedo: state.future.length > 0, edit, undo, redo };
}
export type Editor = ReturnType<typeof useEditor>;
