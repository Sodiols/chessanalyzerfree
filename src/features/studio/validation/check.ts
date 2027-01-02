import { Chess, type Square } from "chess.js";
import { opposite, terminalOf, type Side } from "@/domain/game";
import { canHoldRight, canPassAt, CASTLING, setTurn, toFen, type Draft, type Right } from "../editor/draft";

export type Issue = {
  /** Something is still missing, or something is wrong. */
  kind: "incomplete" | "invalid";
  text: string;
  squares: string[];
  /** A single change that settles it. */
  fix?: { label: string; draft: Draft };
};
export type Check =
  | { status: "incomplete" | "invalid"; issues: Issue[] }
  | { status: "playable"; fen: string; inCheck: boolean }
  /** A legal position with nothing left to play. */
  | { status: "checkmate" | "stalemate" | "insufficient"; fen: string; winner?: Side };

/** After this many half-moves without a capture or pawn move the game is drawn by itself. */
export const AUTOMATIC_DRAW = 150;
const NAME = { w: "White", b: "Black" } as const;
const small = { w: "white", b: "black" } as const;
const list = (squares: string[]) => squares.join(", ").replace(/, ([^,]*)$/, " and $1");

/**
 * Whether standard chess can be played from here. It covers the pieces, both kings, checks, castling, en passant and the counters.
 * It does not prove that a game could have led to the position.
 */
export function checkPosition(draft: Draft): Check {
  const { pieces, turn } = draft;
  const issues: Issue[] = [];
  const find = (piece: string) => Object.keys(pieces).filter((s) => pieces[s] === piece);
  const wrong = (text: string, squares: string[] = [], fix?: Issue["fix"]) => issues.push({ kind: "invalid", text, squares, ...(fix && { fix }) });
  const kings = { w: find("wK"), b: find("bK") };

  const missing = (["w", "b"] as const).filter((side) => !kings[side].length);
  if (missing.length) issues.push({ kind: "incomplete", text: missing.length === 2 ? "Add a white king and a black king to continue." : `Add a ${small[missing[0]]} king to continue.`, squares: [] });
  for (const side of ["w", "b"] as const) if (kings[side].length > 1) wrong(`${NAME[side]} has ${kings[side].length} kings. Keep one.`, kings[side]);

  const edge = [...find("wP"), ...find("bP")].filter((s) => /[18]$/.test(s));
  if (edge.length) wrong(edge.length === 1 ? `Move the pawn on ${edge[0]} away from the ${edge[0][1] === "8" ? "last" : "first"} rank.` : `Pawns cannot stand on the first or last rank. Move the ones on ${list(edge)}.`, edge);

  for (const side of ["w", "b"] as const) {
    const count = (type: string) => find(side + type).length;
    const pawns = count("P");
    const all = Object.values(pieces).filter((p) => p?.[0] === side).length;
    const dark = find(`${side}B`).filter((s) => (s.charCodeAt(0) + Number(s[1])) % 2 === 0).length;
    // A second bishop on the same color of square can only come from a pawn, like a second queen or a third rook.
    const promoted = Math.max(0, count("Q") - 1) + Math.max(0, count("R") - 2) + Math.max(0, count("N") - 2) + Math.max(0, dark - 1) + Math.max(0, count("B") - dark - 1);
    if (all > 16) wrong(`${NAME[side]} has ${all} pieces. A side never has more than 16.`);
    else if (pawns > 8) wrong(`${NAME[side]} has ${pawns} pawns. A side never has more than 8.`);
    else if (promoted > 8 - pawns) wrong(`${NAME[side]} needs ${promoted} promoted ${promoted === 1 ? "pawn" : "pawns"} for these pieces, but only ${8 - pawns} ${8 - pawns === 1 ? "pawn is" : "pawns are"} gone.`);
  }

  const [white, black] = [kings.w[0], kings.b[0]];
  const single = kings.w.length === 1 && kings.b.length === 1;
  const adjacent = single && Math.abs(white.charCodeAt(0) - black.charCodeAt(0)) <= 1 && Math.abs(Number(white[1]) - Number(black[1])) <= 1;
  if (adjacent) wrong("The two kings cannot stand next to each other.", [white, black]);
  else if (single && !edge.length) {
    // Castling and en passant are judged below, and say nothing about who attacks whom.
    const chess = new Chess(toFen({ ...draft, castling: { K: false, Q: false, k: false, q: false }, enPassant: null }));
    const attackers = { w: chess.attackers(white as Square, "b"), b: chess.attackers(black as Square, "w") };
    const waiting = opposite(turn);
    if (attackers.w.length && attackers.b.length) wrong("Both kings are in check at once. Only the side to move can be.", [white, black]);
    else if (attackers[waiting].length) wrong(`${NAME[waiting]} is in check. ${NAME[waiting]} must move first.`, [kings[waiting][0], ...attackers[waiting]], { label: `Let ${NAME[waiting]} move`, draft: setTurn(draft, waiting) });
    else if (attackers[turn].length > 2) wrong(`${NAME[turn]} is in check from ${attackers[turn].length} pieces. Two at once is the most that can happen.`, [kings[turn][0], ...attackers[turn]]);
  }

  for (const right of Object.keys(CASTLING) as Right[]) {
    const { side, king, rook, text } = CASTLING[right];
    if (draft.castling[right] && !canHoldRight(draft, right)) wrong(`${text} castling needs the ${small[side]} king on ${king} and a ${small[side]} rook on ${rook}.`, [king, rook], { label: "Remove this right", draft: { ...draft, castling: { ...draft.castling, [right]: false } } });
  }
  if (draft.enPassant) {
    const clear = { label: "Remove en passant", draft: { ...draft, enPassant: null } };
    if (!canPassAt(draft, draft.enPassant)) wrong(`En passant on ${draft.enPassant} does not fit: no ${small[opposite(turn)]} pawn can have just moved past it.`, [draft.enPassant], clear);
    else if (draft.halfmove) wrong("En passant means a pawn has just moved, so the halfmove clock has to be 0.", [draft.enPassant], { label: "Set the clock to 0", draft: { ...draft, halfmove: 0 } });
  }
  if (draft.halfmove >= AUTOMATIC_DRAW) wrong(`The halfmove clock can be at most ${AUTOMATIC_DRAW - 1}. At ${AUTOMATIC_DRAW} the game is already drawn.`);

  if (issues.length) return { status: issues.some((i) => i.kind === "invalid") ? "invalid" : "incomplete", issues };
  const fen = toFen(draft);
  const end = terminalOf(fen);
  if (end?.kind === "checkmate") return { status: "checkmate", fen, winner: end.winner };
  if (end) return { status: end.reason === "stalemate" ? "stalemate" : "insufficient", fen };
  return { status: "playable", fen, inCheck: new Chess(fen).isCheck() };
}

/** Text from outside. Nothing is loaded unless all of it holds. */
export function checkFen(read: { draft: Draft } | { error: string }): { draft: Draft } | { error: string } {
  if ("error" in read) return read;
  const check = checkPosition(read.draft);
  return "issues" in check ? { error: check.issues[0].text } : read;
}
