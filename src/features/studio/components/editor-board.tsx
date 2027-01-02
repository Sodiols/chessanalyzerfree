"use client";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Chessboard, ChessboardProvider, defaultPieces, SparePiece, type ChessboardOptions } from "react-chessboard";
import { selected } from "@/components/board";
import { DRAG_DISTANCE, useDragTouch } from "@/components/drag-touch";
import { namedPieces, pieceName } from "@/components/pieces";
import type { Side } from "@/domain/game";
import { sounds, type SoundId } from "@/features/sound/manager";
import { cn } from "@/lib/utils";
import { isPiece, PIECES, place, remove, shift, type Draft, type Piece } from "../editor/draft";
import type { Editor } from "../editor/use-editor";

export type Tool = Piece | "eraser" | null;
const pieces = namedPieces(defaultPieces);
const problem: CSSProperties = { boxShadow: "inset 0 0 0 3px rgb(240 122 114 / 0.75)" };
const cursorStyle: CSSProperties = { boxShadow: "inset 0 0 0 4px #4fb58c" };
const LETTERS: Record<string, Piece> = Object.fromEntries(PIECES.map((p) => [p[0] === "w" ? p[1] : p[1].toLowerCase(), p]));
const hear = (sound: SoundId) => sounds.play([{ sound, at: 0 }]);
const KEYS = "Arrow keys move over the squares. Enter places the chosen piece, or picks one up and sets it down. K, Q, R, B, N and P place white pieces, the same letters in lower case black ones. Delete takes a piece off. Escape lets go.";

/** Everything between the drag layer and the board needs the same provider, so the palette is passed in as `children`. */
export const EditorDesk = memo(function EditorDesk({ editor, orientation, tool, setTool, problems, children }: { editor: Pick<Editor, "draft" | "edit">; orientation: Side; tool: Tool; setTool: (tool: Tool) => void; problems: string; children: (board: ReactNode, palette: ReactNode) => ReactNode }) {
  useDragTouch();
  const { draft, edit } = editor;
  const [picked, setPicked] = useState<string | null>(null);
  const [cursor, setCursor] = useState("e4");
  /** The cursor shows only for people who use it. */
  const [keys, setKeys] = useState(false);
  const [said, setSaid] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const from = picked && draft.pieces[picked] ? picked : null;

  const change = useCallback(
    (next: (d: Draft) => Draft, sound: SoundId, text: string) => {
      edit(next);
      hear(sound);
      setSaid(text);
    },
    [edit],
  );
  const erase = useCallback((square: string) => draft.pieces[square] && change((d) => remove(d, square), "takeOff", `${square} is empty.`), [draft, change]);
  const tap = useCallback(
    (square: string) => {
      const here = draft.pieces[square];
      if (tool === "eraser") return void erase(square);
      if (tool) {
        if (here !== tool) change((d) => place(d, square, tool), "move", `${pieceName(tool)} on ${square}.`);
        return;
      }
      if (from && from !== square) {
        change((d) => shift(d, from, square), here ? "capture" : "move", `${pieceName(draft.pieces[from]!)} on ${square}.`);
        setPicked(null);
      } else if (from) setPicked(null);
      else if (here) {
        setPicked(square);
        hear("pickUp");
        setSaid(`${pieceName(here)} picked up from ${square}.`);
      }
    },
    [draft, tool, from, change, erase],
  );

  const choose = useCallback(
    (piece: Piece) => {
      setPicked(null);
      setTool(tool === piece ? null : piece);
      hear(tool === piece ? "putBack" : "pickUp");
    },
    [tool, setTool],
  );

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog]")) return;
      setTool(null);
      setPicked(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setTool]);

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const turned = orientation === "w" ? 1 : -1;
    const [file, rank] = [cursor.charCodeAt(0) - 97, Number(cursor[1])];
    const step = { ArrowLeft: [-turned, 0], ArrowRight: [turned, 0], ArrowUp: [0, turned], ArrowDown: [0, -turned] }[e.key];
    const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
    if (step) {
      const next = "abcdefgh"[clamp(file + step[0], 0, 7)] + clamp(rank + step[1], 1, 8);
      setCursor(next);
      setSaid(`${next}, ${draft.pieces[next] ? pieceName(draft.pieces[next]!) : "empty"}`);
    } else if (e.key === "Enter" || e.key === " ") tap(cursor);
    else if (e.key === "Delete" || e.key === "Backspace") erase(cursor);
    else if (LETTERS[e.key]) {
      if (draft.pieces[cursor] !== LETTERS[e.key]) change((d) => place(d, cursor, LETTERS[e.key]), "move", `${pieceName(LETTERS[e.key])} on ${cursor}.`);
    } else return;
    // Kept away from the board library, which would start a drag of its own.
    e.preventDefault();
    e.stopPropagation();
    setKeys(true);
    frame.current?.focus({ preventScroll: true });
  };

  // One stop in the Tab order for the whole board. The arrow keys do the rest.
  useLayoutEffect(() => {
    const skip = () => frame.current?.querySelectorAll<HTMLElement>('[aria-roledescription=draggable]:not([tabindex="-1"])').forEach((p) => (p.tabIndex = -1));
    const watcher = new MutationObserver(skip);
    if (frame.current) watcher.observe(frame.current, { childList: true, subtree: true, attributeFilter: ["tabindex"] });
    skip();
    return () => watcher.disconnect();
  }, []);

  const options = useMemo((): ChessboardOptions => {
    const styles: Record<string, CSSProperties> = {};
    for (const square of problems ? problems.split(" ") : []) styles[square] = problem;
    if (from) styles[from] = selected;
    if (keys) styles[cursor] = { ...styles[cursor], ...cursorStyle };
    return {
      id: "studio",
      pieces,
      position: Object.fromEntries(Object.entries(draft.pieces).map(([square, piece]) => [square, { pieceType: piece! }])),
      boardOrientation: orientation === "w" ? "white" : "black",
      lightSquareStyle: { backgroundColor: "var(--color-square-light)" },
      darkSquareStyle: { backgroundColor: "var(--color-square-dark)" },
      lightSquareNotationStyle: { color: "#4d5a64" },
      darkSquareNotationStyle: { color: "#fff" },
      alphaNotationStyle: { fontSize: 11 },
      numericNotationStyle: { fontSize: 11 },
      boardStyle: { borderRadius: 3, overflow: "hidden" },
      squareStyles: styles,
      dropSquareStyle: { boxShadow: "inset 0 0 0 4px #1f7a58" },
      showAnimations: false,
      allowDrawingArrows: false,
      allowDragOffBoard: true,
      dragActivationDistance: DRAG_DISTANCE,
      draggingPieceStyle: { transform: "none" },
      draggingPieceGhostStyle: { opacity: 0.25 },
      onPieceClick: ({ isSparePiece, piece }) => {
        if (isSparePiece && isPiece(piece.pieceType)) choose(piece.pieceType);
      },
      onPieceDrag: () => {
        setPicked(null);
        setKeys(false);
        hear("pickUp");
      },
      onPieceDragCancel: () => hear("putBack"),
      // Only reducers and setters in here: the library keeps the version from the start of the drag.
      onPieceDrop: ({ piece, sourceSquare, targetSquare }) => {
        const code = piece.pieceType as Piece;
        if (piece.isSparePiece) {
          if (!targetSquare) return hear("putBack"), false;
          change((d) => place(d, targetSquare, code), "move", `${pieceName(code)} on ${targetSquare}.`);
        } else if (!targetSquare) change((d) => remove(d, sourceSquare), "takeOff", `${sourceSquare} is empty.`);
        else if (targetSquare === sourceSquare) return hear("putBack"), false;
        else change((d) => shift(d, sourceSquare, targetSquare), "move", `${pieceName(code)} on ${targetSquare}.`);
        return true;
      },
      onSquareClick: ({ square }) => {
        setKeys(false);
        setCursor(square);
        tap(square);
      },
      onSquareRightClick: ({ square }) => erase(square),
    };
  }, [draft, orientation, problems, from, keys, cursor, choose, change, tap, erase]);

  return (
    <ChessboardProvider options={options}>
      {children(
        <div
          ref={frame}
          role="application"
          aria-label="Board editor"
          aria-describedby="studio-keys"
          tabIndex={0}
          onKeyDownCapture={onKey}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setKeys(false)}
          data-tool={tool ?? undefined}
          className="relative w-full select-none"
        >
          <Chessboard />
          <p id="studio-keys" className="sr-only">
            {KEYS}
          </p>
          <p role="status" className="sr-only">
            {said}
          </p>
        </div>,
        <Palette tool={tool} choose={choose} />,
      )}
    </ChessboardProvider>
  );
});

/** Two more ranks of the board, holding one of everything. */
function Palette({ tool, choose }: { tool: Tool; choose: (piece: Piece) => void }) {
  return (
    <div role="group" aria-label="Pieces" className="grid grid-cols-6 overflow-hidden rounded-sm select-none">
      {PIECES.map((piece, i) => (
        <Spare key={piece} piece={piece} light={(Math.floor(i / 6) + i) % 2 === 0} chosen={tool === piece} choose={choose} />
      ))}
    </div>
  );
}

function Spare({ piece, light, chosen, choose }: { piece: Piece; light: boolean; chosen: boolean; choose: (piece: Piece) => void }) {
  const touched = useRef<{ x: number; y: number } | null>(null);
  const cell = useRef<HTMLDivElement>(null);
  // The library owns the button. This only tells it whether it is pressed, after every render because a drag resets it.
  useEffect(() => cell.current?.firstElementChild?.setAttribute("aria-pressed", String(chosen)));
  return (
    <div
      ref={cell}
      data-spare={piece}
      onKeyDownCapture={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        // A key chooses the piece. Without this the library would begin to drag it with the arrow keys.
        e.preventDefault();
        e.stopPropagation();
        choose(piece);
      }}
      onTouchStart={(e) => (touched.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const t = e.changedTouches[0];
        const from = touched.current;
        if (!from || Math.hypot(t.clientX - from.x, t.clientY - from.y) >= 6) return;
        // The mouse events a browser adds after a tap would start a drag in the library, which then swallows the click.
        e.preventDefault();
        choose(piece);
      }}
      style={chosen ? selected : undefined}
      className={cn("relative aspect-square max-h-14 w-full [&>[role=button]]:mx-auto [&>[role=button]]:aspect-square [&>[role=button]]:h-full [&>[role=button]]:-outline-offset-4", light ? "bg-square-light" : "bg-square-dark")}
    >
      <SparePiece pieceType={piece} />
    </div>
  );
}
