"use client";
import { Chess, type PieceSymbol, type Square } from "chess.js";
import dynamic from "next/dynamic";
import { useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type FormEvent } from "react";
import { PIECE_NAME } from "@/domain/tactics";
import type { Side } from "@/domain/game";
import { sounds } from "@/features/sound/manager";
import { useMedia } from "@/lib/use-media";
import { BoardBadge, type Badge } from "./board-badge";
import { PIECE_MS } from "./flight";
import { GLIDE, glides, type Glide } from "./glide";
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
  onMove?: (uci: string, /** The piece was let go on its square, so nothing is left to animate. */ dropped: boolean) => void;
  label?: string;
  /** Quality of `lastMove`. Leave it out wherever it would give an answer away. */
  badge?: Badge;
};

const selected: CSSProperties = { boxShadow: "inset 0 0 0 4px #1f7a58" };
const target: CSSProperties = { backgroundImage: "radial-gradient(circle, rgb(20 60 45 / 0.6) 20%, transparent 22%)" };
const moved: CSSProperties = { backgroundColor: "rgb(79 181 140 / 0.5)" };

export function Board({ fen, orientation, lastMove, arrows = [], onMove, label, badge }: Props) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [picked, setPicked] = useState<{ fen: string; square: string } | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const chess = useMemo(() => new Chess(fen), [fen]);
  const from = picked?.fen === fen ? picked.square : null;
  const targets = useMemo(() => (from && onMove ? chess.moves({ square: from as Square, verbose: true }) : []), [chess, from, onMove]);

  const frame = useRef<HTMLDivElement>(null);
  const shown = useRef({ fen, orientation });
  const waiting = useRef<Glide[]>([]);
  /** A piece let go by hand is on its square already. Anything else that moves with it, such as a castling rook, still glides. */
  const dropped = useRef("");
  useLayoutEffect(() => {
    const moves = shown.current.orientation === orientation && shown.current.fen !== fen && !still ? glides(shown.current.fen, fen).filter((m) => m.to !== dropped.current) : [];
    shown.current = { fen, orientation };
    dropped.current = "";
    waiting.current = moves;
  }, [fen, orientation, still]);

  // The library draws the new position a moment later. This runs right after it did and before the browser paints, so each piece
  // starts where it was and never flashes on its new square. It also takes the pieces out of the Tab order: 32 stops would be
  // too many, and keyboard players use the notation field instead.
  useLayoutEffect(() => {
    const skip = () => frame.current?.querySelectorAll<HTMLElement>("[aria-roledescription=draggable]:not([tabindex=\"-1\"])").forEach((e) => (e.tabIndex = -1));
    const glide = () => {
      const square = (name: string) => frame.current?.querySelector<HTMLElement>(`[data-square="${name}"]`);
      const found = waiting.current.map((m) => ({ start: square(m.from), end: square(m.to), piece: square(m.to)?.querySelector<HTMLElement>(`[data-piece="${m.piece}"]`) }));
      // Something else on the board changed first, such as the badge.
      if (!found.every((f) => f.piece)) return;
      for (const { start, end, piece } of found) {
        if (!start || !end || !piece) continue;
        const [a, b] = [start.getBoundingClientRect(), end.getBoundingClientRect()];
        piece.style.position = "relative";
        piece.style.zIndex = "10";
        piece.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: "none" }], { duration: PIECE_MS, easing: GLIDE }).onfinish = () => {
          piece.style.position = "";
          piece.style.zIndex = "";
        };
      }
      waiting.current = [];
    };
    const watcher = new MutationObserver((changes) => {
      skip();
      if (waiting.current.length && changes.some((c) => c.type === "childList")) glide();
    });
    if (frame.current) watcher.observe(frame.current, { childList: true, subtree: true, attributeFilter: ["tabindex"] });
    skip();
    return () => watcher.disconnect();
  }, []);

  const attempt = (source: string, to: string, byHand: boolean): boolean => {
    if (!onMove) return false;
    const options = chess.moves({ square: source as Square, verbose: true }).filter((m) => m.to === to);
    if (!options.length) return false;
    setPicked(null);
    if (options.length > 1) setPromotion({ from: source, to });
    else {
      if (byHand) dropped.current = to;
      onMove(options[0].lan, byHand);
    }
    return true;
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
          // Its own animation starts late and is cut off by a timer. See the glide above.
          showAnimations: false,
          draggingPieceStyle: { transform: "none" },
          draggingPieceGhostStyle: { opacity: 0 },
          canDragPiece: ({ piece }) => piece.pieceType[0] === chess.turn(),
          onPieceDragCancel: () => sounds.play([{ sound: "putBack", at: 0 }]),
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            if (!targetSquare || targetSquare === sourceSquare) sounds.play([{ sound: "putBack", at: 0 }]);
            else if (attempt(sourceSquare, targetSquare, true)) return !isPromotion(chess, sourceSquare, targetSquare);
            else sounds.play([{ sound: "illegal", at: 0 }]);
            return false;
          },
          onSquareClick: ({ square, piece }) => {
            if (!onMove) return;
            if (from && attempt(from, square, false)) return;
            const own = piece?.pieceType[0] === chess.turn();
            if (from && !own) sounds.play([{ sound: "illegal", at: 0 }]);
            setPicked(own && square !== from ? { fen, square } : null);
          },
        }}
      />
      {badge && <BoardBadge label={badge.label} cue={badge.cue} move={lastMove} orientation={orientation} settleMs={badge.landed ? 0 : PIECE_MS} still={still} />}
      <p className="sr-only">{describeBoard(chess)}</p>
      <Dialog open={!!promotion} onOpenChange={(open) => !open && (setPromotion(null), sounds.play([{ sound: "putBack", at: 0 }]))} title="Promote the pawn to">
        <div className="grid grid-cols-2 gap-2">
          {(["q", "r", "b", "n"] as const).map((p) => (
            <Button
              key={p}
              className="capitalize"
              onClick={() => {
                if (promotion) onMove?.(promotion.from + promotion.to + p, false);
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

const isPromotion = (chess: Chess, from: string, to: string) => chess.get(from as Square)?.type === "p" && /[18]$/.test(to);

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
      if (value) sounds.play([{ sound: "illegal", at: 0 }]);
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
