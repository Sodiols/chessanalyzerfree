"use client";
import { Chess, type PieceSymbol, type Square } from "chess.js";
import dynamic from "next/dynamic";
import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type FormEvent } from "react";
import { PIECE_NAME } from "@/domain/tactics";
import type { Side } from "@/domain/game";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

const Chessboard = dynamic(
  () =>
    import("react-chessboard").then(({ Chessboard: Base, defaultPieces }) => {
      // The library renders each piece as an unnamed button, so the name goes inside it.
      const pieces: typeof defaultPieces = Object.fromEntries(
        Object.entries(defaultPieces).map(([key, draw]) => [
          key,
          (props) => (
            <>
              <span className="sr-only">{`${key[0] === "w" ? "White" : "Black"} ${PIECE_NAME[key[1].toLowerCase() as PieceSymbol]}`}</span>
              {draw(props)}
            </>
          ),
        ]),
      );
      return function NamedBoard({ options }: ComponentProps<typeof Base>) {
        return <Base options={{ ...options, pieces }} />;
      };
    }),
  {
  ssr: false,
  loading: () => <div className="aspect-square w-full bg-square-dark/40" />,
  },
);

export type BoardArrow = { from: string; to: string; tone: "best" | "played" };
const ARROW = { best: "#2f9e74", played: "#d9863f" };

type Props = {
  fen: string;
  orientation: Side;
  lastMove?: string;
  arrows?: BoardArrow[];
  /** Omit for a board that only displays. */
  onMove?: (uci: string) => void;
  label?: string;
};

const selected: CSSProperties = { boxShadow: "inset 0 0 0 4px #1f7a58" };
const target: CSSProperties = { backgroundImage: "radial-gradient(circle, rgb(20 60 45 / 0.6) 20%, transparent 22%)" };
const moved: CSSProperties = { backgroundColor: "rgb(79 181 140 / 0.5)" };

export function Board({ fen, orientation, lastMove, arrows = [], onMove, label }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [picked, setPicked] = useState<{ fen: string; square: string } | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const chess = useMemo(() => new Chess(fen), [fen]);
  const from = picked?.fen === fen ? picked.square : null;
  const targets = useMemo(() => (from && onMove ? chess.moves({ square: from as Square, verbose: true }) : []), [chess, from, onMove]);

  // 32 pieces would be 32 stops for the Tab key. Keyboard players use the notation field instead.
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const skip = () => frame.current?.querySelectorAll<HTMLElement>("[aria-roledescription=draggable]:not([tabindex=\"-1\"])").forEach((e) => (e.tabIndex = -1));
    const watcher = new MutationObserver(skip);
    if (frame.current) watcher.observe(frame.current, { childList: true, subtree: true, attributeFilter: ["tabindex"] });
    skip();
    return () => watcher.disconnect();
  }, []);

  const attempt = (source: string, to: string): boolean => {
    if (!onMove) return false;
    const options = chess.moves({ square: source as Square, verbose: true }).filter((m) => m.to === to);
    if (!options.length) return false;
    setPicked(null);
    if (options.length > 1) setPromotion({ from: source, to });
    else onMove(options[0].lan);
    return options.length === 1;
  };

  const styles: Record<string, CSSProperties> = {};
  if (lastMove) for (const s of [lastMove.slice(0, 2), lastMove.slice(2, 4)]) styles[s] = moved;
  if (from) styles[from] = { ...styles[from], ...selected };
  for (const m of targets) styles[m.to] = { ...styles[m.to], ...target };

  return (
    <div ref={frame} role="group" aria-label={label ?? "Chessboard"} className="relative w-full select-none">
      <Chessboard
        options={{
          id: `board-${id}`,
          position: fen,
          boardOrientation: orientation === "w" ? "white" : "black",
          lightSquareStyle: { backgroundColor: "var(--color-square-light)" },
          darkSquareStyle: { backgroundColor: "var(--color-square-dark)" },
          lightSquareNotationStyle: { color: "#4d5a64" },
          darkSquareNotationStyle: { color: "#fff" },
          boardStyle: { borderRadius: 3, overflow: "hidden" },
          squareStyles: styles,
          arrows: arrows.map((a) => ({ startSquare: a.from, endSquare: a.to, color: ARROW[a.tone] })),
          alphaNotationStyle: { fontSize: 11 },
          numericNotationStyle: { fontSize: 11 },
          allowDrawingArrows: false,
          allowDragging: !!onMove,
          allowDragOffBoard: false,
          // Lets a finger scroll the page unless it is clearly dragging a piece.
          dragActivationDistance: 6,
          animationDurationInMs: 150,
          canDragPiece: ({ piece }) => piece.pieceType[0] === chess.turn(),
          onPieceDrop: ({ sourceSquare, targetSquare }) => !!targetSquare && attempt(sourceSquare, targetSquare),
          onSquareClick: ({ square, piece }) => {
            if (!onMove) return;
            if (from && attempt(from, square)) return;
            setPicked(piece?.pieceType[0] === chess.turn() && square !== from ? { fen, square } : null);
          },
        }}
      />
      <p className="sr-only">{describeBoard(chess)}</p>
      <Dialog open={!!promotion} onOpenChange={(open) => !open && setPromotion(null)} title="Promote the pawn to">
        <div className="grid grid-cols-2 gap-2">
          {(["q", "r", "b", "n"] as const).map((p) => (
            <Button
              key={p}
              className="capitalize"
              onClick={() => {
                if (promotion) onMove?.(promotion.from + promotion.to + p);
                setPromotion(null);
              }}
            >
              {PIECE_NAME[p]}
            </Button>
          ))}
        </div>
      </Dialog>
    </div>
  );
}

function describeBoard(chess: Chess): string {
  const list = (color: Side) =>
    chess
      .board()
      .flat()
      .filter((p) => p?.color === color)
      .map((p) => `${PIECE_NAME[p!.type]} ${p!.square}`)
      .join(", ");
  return `${chess.turn() === "w" ? "White" : "Black"} to move${chess.isCheck() ? ", in check" : ""}. White: ${list("w")}. Black: ${list("b")}.`;
}

/** Playing by notation, for anyone who does not drag pieces. */
export function MoveInput({ fen, onMove, className }: { fen: string; onMove: (uci: string) => void; className?: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const chess = new Chess(fen);
    const value = text.trim();
    try {
      const uci = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/i.exec(value.toLowerCase());
      const move = uci ? chess.move({ from: uci[1], to: uci[2], promotion: uci[3] }) : chess.move(value, { strict: false });
      setText("");
      setError("");
      onMove(move.lan);
    } catch {
      setError(value ? `${value} is not a legal move here.` : "Type a move such as Nf3 or e2e4.");
    }
  };
  return (
    <form onSubmit={submit} className={className} noValidate>
      <label htmlFor={id} className="sr-only">
        Type a move
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a move, e.g. Nf3"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}-e` : undefined}
          className="h-9 w-full min-w-0 rounded-md border border-line-strong bg-canvas px-3 text-sm placeholder:text-soft/80"
        />
        <Button type="submit" size="sm">
          Play
        </Button>
      </div>
      {error && (
        <p id={`${id}-e`} role="alert" className="mt-1 text-sm text-blunder">
          {error}
        </p>
      )}
    </form>
  );
}
