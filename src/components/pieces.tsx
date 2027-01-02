import type { PieceSymbol } from "chess.js";
import type { PieceRenderObject } from "react-chessboard";
import { PIECE_NAME } from "@/domain/tactics";

/** "White queen" for "wQ". */
export const pieceName = (code: string) => `${code[0] === "w" ? "White" : "Black"} ${PIECE_NAME[code[1].toLowerCase() as PieceSymbol]}`;

/** The library renders each piece as an unnamed button, so the name goes inside it. */
export const namedPieces = (pieces: PieceRenderObject): PieceRenderObject =>
  Object.fromEntries(
    Object.entries(pieces).map(([key, draw]) => [
      key,
      (props) => (
        <>
          <span className="sr-only">{pieceName(key)}</span>
          {draw(props)}
        </>
      ),
    ]),
  );
