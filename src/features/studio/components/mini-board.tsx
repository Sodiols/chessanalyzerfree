import { defaultPieces } from "react-chessboard";
import type { Side } from "@/domain/game";
import type { Draft } from "../editor/draft";

/** A picture of a position. No squares to click and no drag layer, so a page can show many of them. */
export default function MiniBoard({ pieces, orientation = "w", label }: { pieces: Draft["pieces"]; orientation?: Side; label: string }) {
  return (
    <div role="img" aria-label={label} className="relative aspect-square w-full overflow-hidden rounded-sm bg-square-light">
      <svg viewBox="0 0 8 8" aria-hidden className="absolute inset-0 size-full fill-square-dark" shapeRendering="crispEdges">
        {Array.from({ length: 8 }, (_, row) => Array.from({ length: 4 }, (_, i) => <rect key={`${row}${i}`} x={i * 2 + ((row + 1) % 2)} y={row} width={1} height={1} />))}
      </svg>
      {Object.entries(pieces).map(([square, piece]) => {
        const [file, rank] = [square.charCodeAt(0) - 97, Number(square[1]) - 1];
        return (
          <span key={square} aria-hidden className="absolute size-1/8" style={{ left: `${(orientation === "w" ? file : 7 - file) * 12.5}%`, top: `${(orientation === "w" ? 7 - rank : rank) * 12.5}%` }}>
            {defaultPieces[piece!]()}
          </span>
        );
      })}
    </div>
  );
}
