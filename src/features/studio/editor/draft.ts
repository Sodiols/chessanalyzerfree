import { z } from "@/config/zod";
import { sideSchema, opposite, type Side } from "@/domain/game";

/** Written like the board library writes them: color, then piece. */
export const PIECES = ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"] as const;
export type Piece = (typeof PIECES)[number];
export const isPiece = (value: string): value is Piece => (PIECES as readonly string[]).includes(value);

const RIGHTS = ["K", "Q", "k", "q"] as const;
export type Right = (typeof RIGHTS)[number];
const squareSchema = z.string().regex(/^[a-h][1-8]$/);

/**
 * A position while it is being built. Anything can stand anywhere, and nothing here knows the rules, so it is never given to
 * chess.js or the engine. `checkPosition` turns a finished one into a FEN that can be.
 */
export const draftSchema = z.object({
  pieces: z.partialRecord(squareSchema, z.enum(PIECES)),
  turn: sideSchema,
  castling: z.object({ K: z.boolean(), Q: z.boolean(), k: z.boolean(), q: z.boolean() }),
  enPassant: squareSchema.nullable(),
  halfmove: z.number().int().min(0).max(999),
  fullmove: z.number().int().min(1).max(9999),
});
export type Draft = z.infer<typeof draftSchema>;

export const EMPTY: Draft = { pieces: {}, turn: "w", castling: { K: false, Q: false, k: false, q: false }, enPassant: null, halfmove: 0, fullmove: 1 };

/** The king and the rook every castling right needs. */
export const CASTLING: Record<Right, { side: Side; king: string; rook: string; text: string }> = {
  K: { side: "w", king: "e1", rook: "h1", text: "White kingside" },
  Q: { side: "w", king: "e1", rook: "a1", text: "White queenside" },
  k: { side: "b", king: "e8", rook: "h8", text: "Black kingside" },
  q: { side: "b", king: "e8", rook: "a8", text: "Black queenside" },
};
export const canHoldRight = ({ pieces }: Pick<Draft, "pieces">, right: Right) => {
  const { side, king, rook } = CASTLING[right];
  return pieces[king] === `${side}K` && pieces[rook] === `${side}R`;
};

/** The pawn that just moved two squares, and where it came from. */
const passed = (target: string, turn: Side) => {
  const file = target[0];
  return turn === "w" ? { pawn: `${file}5`, origin: `${file}7`, rank: "6" } : { pawn: `${file}4`, origin: `${file}2`, rank: "3" };
};
export function canPassAt({ pieces, turn }: Pick<Draft, "pieces" | "turn">, target: string): boolean {
  const { pawn, origin, rank } = passed(target, turn);
  return target[1] === rank && pieces[pawn] === `${opposite(turn)}P` && !pieces[target] && !pieces[origin];
}
export const passTargets = (draft: Draft) => [..."abcdefgh"].map((file) => file + (draft.turn === "w" ? "6" : "3")).filter((s) => canPassAt(draft, s));

/** Drops castling and en passant that the pieces no longer allow. It never grants anything. */
function tidy(draft: Draft): Draft {
  const castling = { ...draft.castling };
  for (const right of RIGHTS) castling[right] &&= canHoldRight(draft, right);
  return { ...draft, castling, enPassant: draft.enPassant && canPassAt(draft, draft.enPassant) ? draft.enPassant : null };
}

export const place = (draft: Draft, square: string, piece: Piece): Draft => (draft.pieces[square] === piece ? draft : tidy({ ...draft, pieces: { ...draft.pieces, [square]: piece } }));

export function remove(draft: Draft, square: string): Draft {
  if (!draft.pieces[square]) return draft;
  const pieces = { ...draft.pieces };
  delete pieces[square];
  return tidy({ ...draft, pieces });
}

/** Whatever stands on the target square is replaced. */
export function shift(draft: Draft, from: string, to: string): Draft {
  const piece = draft.pieces[from];
  if (!piece || from === to) return draft;
  const pieces = { ...draft.pieces, [to]: piece };
  delete pieces[from];
  return tidy({ ...draft, pieces });
}

/** Every piece changes its color and stays where it is. */
export const swapColors = (draft: Draft): Draft =>
  tidy({ ...draft, pieces: Object.fromEntries(Object.entries(draft.pieces).map(([square, piece]) => [square, ((piece![0] === "w" ? "b" : "w") + piece![1]) as Piece])) });

export const setTurn = (draft: Draft, turn: Side): Draft => (draft.turn === turn ? draft : tidy({ ...draft, turn }));
export const setRight = (draft: Draft, right: Right, on: boolean): Draft => ({ ...draft, castling: { ...draft.castling, [right]: on && canHoldRight(draft, right) } });
/** Only a pawn that moved this very turn can be taken like this, so the clock starts again. */
export const setEnPassant = (draft: Draft, target: string | null): Draft => (target ? { ...draft, enPassant: target, halfmove: 0 } : { ...draft, enPassant: null });

/** All six fields, also for a position that is not finished. Only `checkPosition` says whether anything else may read it. */
export function toFen({ pieces, turn, castling, enPassant, halfmove, fullmove }: Draft): string {
  const rows = [8, 7, 6, 5, 4, 3, 2, 1].map((rank) => {
    let row = "";
    for (const file of "abcdefgh") {
      const piece = pieces[file + rank];
      row += piece ? (piece[0] === "w" ? piece[1] : piece[1].toLowerCase()) : "1";
    }
    return row.replace(/1+/g, (gap) => String(gap.length));
  });
  return `${rows.join("/")} ${turn} ${RIGHTS.filter((r) => castling[r]).join("") || "-"} ${enPassant ?? "-"} ${halfmove} ${fullmove}`;
}

/** Reads the six fields exactly as written. Whether the position makes sense is a separate question. */
export function readFen(text: string): { draft: Draft } | { error: string } {
  const fields = text.trim().split(/\s+/);
  if (!text.trim()) return { error: "Paste a FEN first." };
  if (fields.length !== 6) return { error: `A FEN has six parts separated by spaces. This text has ${fields.length}.` };
  const [placement, turn, castling, enPassant, halfmove, fullmove] = fields;
  const rows = placement.split("/");
  if (rows.length !== 8) return { error: `The board part needs 8 ranks separated by slashes. This one has ${rows.length}.` };
  const pieces: Draft["pieces"] = {};
  for (const [i, row] of rows.entries()) {
    let file = 0;
    for (const c of row) {
      if (/[1-8]/.test(c)) file += Number(c);
      else if (/[kqrbnp]/i.test(c)) {
        if (file < 8) pieces["abcdefgh"[file] + (8 - i)] = `${c < "a" ? "w" : "b"}${c.toUpperCase()}` as Piece;
        file++;
      } else return { error: `“${c}” is not a piece. FEN uses K Q R B N P for White and k q r b n p for Black.` };
    }
    if (file !== 8 || /\d\d/.test(row)) return { error: `Rank ${8 - i} (“${row}”) does not add up to 8 squares.` };
  }
  if (turn !== "w" && turn !== "b") return { error: `The side to move has to be w or b, not “${turn}”.` };
  if (!/^(-|K?Q?k?q?)$/.test(castling) || !castling) return { error: `The castling part has to be - or letters from KQkq in that order, not “${castling}”.` };
  if (!/^(-|[a-h][36])$/.test(enPassant)) return { error: `The en passant part has to be - or a square such as e3, not “${enPassant}”.` };
  if (!/^\d{1,3}$/.test(halfmove)) return { error: `The halfmove clock has to be a number, not “${halfmove}”.` };
  if (!/^[1-9]\d{0,3}$/.test(fullmove)) return { error: `The move number has to be 1 or more, not “${fullmove}”.` };
  const has = (right: Right) => castling.includes(right);
  return { draft: { pieces, turn, castling: { K: has("K"), Q: has("Q"), k: has("k"), q: has("q") }, enPassant: enPassant === "-" ? null : enPassant, halfmove: Number(halfmove), fullmove: Number(fullmove) } };
}

/** For FENs that come from our own rules engine. */
export function draftOf(fen: string): Draft {
  const read = readFen(fen);
  if ("error" in read) throw new Error(read.error);
  return read.draft;
}
