import { describe, expect, it } from "vitest";
import { START_FEN } from "@/domain/game";
import { draftOf, EMPTY, PIECES, place, readFen, remove, setEnPassant, setRight, setTurn, shift, swapColors, toFen, type Draft, type Piece } from "@/features/studio/editor/draft";
import { editReducer } from "@/features/studio/editor/use-editor";
import { checkFen, checkPosition } from "@/features/studio/validation/check";

const put = (pieces: Record<string, Piece>, rest: Partial<Draft> = {}): Draft => ({ ...EMPTY, pieces, ...rest });
const issues = (d: Draft) => {
  const check = checkPosition(d);
  return "issues" in check ? check.issues.map((i) => i.text) : [];
};

describe("the draft", () => {
  it("starts empty, without rights, and holds any number of any piece anywhere", () => {
    expect(toFen(EMPTY)).toBe("8/8/8/8/8/8/8/8 w - - 0 1");
    const all = PIECES.reduce((d, piece, i) => place(d, "abcdefgh"[i % 8] + (i < 8 ? 8 : 1), piece), EMPTY);
    expect(Object.values(all.pieces).toSorted()).toEqual(PIECES.toSorted());
    const queens = ["a1", "b1", "c1", "d1", "e1"].reduce((d, s) => place(d, s, "wQ"), EMPTY);
    expect(toFen(queens)).toMatch(/\/QQQQQ3 w/);
    expect(place(EMPTY, "e8", "wP").pieces.e8).toBe("wP");
  });

  it("moves, replaces and removes without any rules", () => {
    const d = put({ a1: "wB", b1: "bK" });
    expect(shift(d, "a1", "b1").pieces).toEqual({ b1: "wB" });
    expect(remove(d, "a1").pieces).toEqual({ b1: "bK" });
    expect(remove(d, "h8")).toBe(d);
    expect(shift(d, "h8", "a1")).toBe(d);
    expect(d.pieces).toEqual({ a1: "wB", b1: "bK" });
    expect(swapColors(d).pieces).toEqual({ a1: "bB", b1: "wK" });
  });

  it("takes castling rights away when a king or rook leaves, and never gives them", () => {
    const start = draftOf(START_FEN);
    expect(start.castling).toEqual({ K: true, Q: true, k: true, q: true });
    expect(remove(start, "h1").castling).toEqual({ K: false, Q: true, k: true, q: true });
    expect(shift(start, "e8", "e4").castling).toMatchObject({ K: true, k: false, q: false });
    expect(place(remove(start, "h1"), "h1", "wR").castling.K).toBe(false);
    expect(place(start, "a1", "bR").castling.Q).toBe(false);
    expect(setRight(put({ e1: "wK" }), "K", true).castling.K).toBe(false);
    expect(setRight(put({ e1: "wK", h1: "wR" }), "K", true).castling.K).toBe(true);
  });

  it("drops en passant once it no longer fits, and resets the clock when it is set", () => {
    const d = setEnPassant(put({ e4: "wP", d4: "bP" }, { turn: "b", halfmove: 7 }), "e3");
    expect(d).toMatchObject({ enPassant: "e3", halfmove: 0 });
    expect(setTurn(d, "w").enPassant).toBeNull();
    expect(remove(d, "e4").enPassant).toBeNull();
    expect(place(d, "e2", "wQ").enPassant).toBeNull();
  });

  it("undoes and redoes, groups typing, and forgets the future after a new edit", () => {
    let s = { draft: EMPTY, past: [] as Draft[], future: [] as Draft[] };
    const edit = (change: (d: Draft) => Draft, group?: string) => (s = editReducer(s, { type: "edit", change, group }));
    edit((d) => place(d, "a1", "wK"));
    edit((d) => place(d, "b2", "bQ"));
    edit((d) => d);
    expect(s.past).toHaveLength(2);
    s = editReducer(s, { type: "undo" });
    expect(s.draft.pieces).toEqual({ a1: "wK" });
    s = editReducer(s, { type: "redo" });
    expect(s.draft.pieces).toEqual({ a1: "wK", b2: "bQ" });
    s = editReducer(s, { type: "undo" });
    edit((d) => ({ ...d, fullmove: 1 + 1 }), "n");
    edit((d) => ({ ...d, fullmove: 23 }), "n");
    expect(s.future).toEqual([]);
    expect(s.past).toHaveLength(2);
    s = editReducer(editReducer(s, { type: "undo" }), { type: "undo" });
    expect(s.draft).toEqual(EMPTY);
  });
});

describe("checking a position", () => {
  it("asks for missing kings and names extra ones", () => {
    expect(checkPosition(EMPTY)).toMatchObject({ status: "incomplete", issues: [{ text: "Add a white king and a black king to continue." }] });
    expect(issues(put({ e1: "wK" }))).toEqual(["Add a black king to continue."]);
    const two = checkPosition(put({ e1: "wK", a1: "wK", e8: "bK" }));
    expect(two).toMatchObject({ status: "invalid", issues: [{ squares: ["e1", "a1"] }] });
  });

  it("keeps kings apart and pawns off the edge", () => {
    expect(issues(put({ e4: "wK", e5: "bK" }))).toEqual(["The two kings cannot stand next to each other."]);
    expect(issues(put({ e4: "wK", g5: "bK", a8: "wP" }))).toEqual(["Move the pawn on a8 away from the last rank."]);
    expect(issues(put({ e4: "wK", g5: "bK", a1: "bP", h8: "bP" }))[0]).toMatch(/a1 and h8/);
  });

  it("tells who has to move when a king is in check, and accepts a check against the side to move", () => {
    const d = put({ e1: "wK", e8: "bR", a8: "bK" }, { turn: "b" });
    const check = checkPosition(d);
    expect(check).toMatchObject({ status: "invalid", issues: [{ text: "White is in check. White must move first.", squares: ["e1", "e8"] }] });
    const fixed = checkPosition("issues" in check ? check.issues[0].fix!.draft : EMPTY);
    expect(fixed).toMatchObject({ status: "playable", inCheck: true });
    expect(issues(put({ e1: "wK", e7: "bR", a8: "bK", a1: "wR" }))).toEqual(["Both kings are in check at once. Only the side to move can be."]);
    expect(issues(put({ e1: "wK", e7: "bR", a5: "bB", d3: "bN", h8: "bK" }))[0]).toMatch(/3 pieces/);
  });

  it("checks castling, en passant and the clock", () => {
    const kings = { e1: "wK", e8: "bK" } as const;
    expect(issues(put(kings, { castling: { K: true, Q: false, k: false, q: false } }))[0]).toBe("White kingside castling needs the white king on e1 and a white rook on h1.");
    expect(issues(put(kings, { enPassant: "d6" }))[0]).toMatch(/En passant on d6 does not fit/);
    expect(issues(put({ ...kings, d5: "bP", e5: "wP" }, { enPassant: "d6" }))).toEqual([]);
    expect(issues(put({ ...kings, d5: "bP", e5: "wP" }, { enPassant: "d6", halfmove: 3 }))[0]).toMatch(/has to be 0/);
    expect(issues(put({ ...kings, a2: "wP" }, { halfmove: 150 }))[0]).toMatch(/at most 149/);
  });

  it("counts pieces against the pawns that could have been promoted", () => {
    const nine = Object.fromEntries([..."abcdefgh"].map((f) => [`${f}2`, "wP"])) as Record<string, Piece>;
    const kings = { e1: "wK", e8: "bK" } as const;
    expect(issues(put({ ...kings, ...nine, a3: "wP" }))[0]).toBe("White has 9 pawns. A side never has more than 8.");
    expect(issues(put({ ...kings, ...nine, a3: "wQ", b3: "wQ" }))[0]).toBe("White needs 1 promoted pawn for these pieces, but only 0 pawns are gone.");
    // Two bishops on squares of one color need a promotion, two on different colors do not.
    expect(issues(put({ ...kings, ...nine, a3: "wB", c3: "wB" }))[0]).toMatch(/1 promoted pawn/);
    expect(issues(put({ ...kings, ...nine, a3: "wB", b3: "wB" }))).toEqual([]);
    expect(issues(put({ ...kings, a3: "wQ", a4: "wQ", a5: "wQ", b3: "wN" }, { turn: "w" }))).not.toContain(expect.stringMatching(/promoted/));
    const many = Object.fromEntries([..."abcdefgh"].flatMap((f) => [[`${f}3`, "wN"], [`${f}4`, "wN"]])) as Record<string, Piece>;
    expect(issues(put({ ...kings, ...many }))[0]).toBe("White has 17 pieces. A side never has more than 16.");
  });

  it("tells finished positions from playable ones", () => {
    expect(checkPosition(draftOf("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1"))).toMatchObject({ status: "checkmate", winner: "w" });
    expect(checkPosition(draftOf("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")).status).toBe("stalemate");
    expect(checkPosition(draftOf("7k/8/6K1/8/8/8/8/6B1 w - - 0 1")).status).toBe("insufficient");
    expect(checkPosition(draftOf(START_FEN))).toEqual({ status: "playable", fen: START_FEN, inCheck: false });
  });
});

describe("FEN", () => {
  it("keeps all six fields", () => {
    for (const fen of [START_FEN, "r3k2r/8/8/8/8/8/8/R3K2R b Kq - 12 34", "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2", "8/2k5/8/8/8/2K5/6p1/8 b - - 4 57", "8/8/8/8/8/8/8/8 w - - 0 1"]) {
      const read = readFen(`  ${fen.replaceAll(" ", "   ")} `);
      expect("draft" in read && toFen(read.draft)).toBe(fen);
    }
  });

  it("explains what is malformed", () => {
    const error = (text: string) => (readFen(text) as { error: string }).error;
    expect(error("")).toMatch(/Paste/);
    expect(error("8/8/8/8/8/8/8/8 w")).toMatch(/six parts.*has 2/);
    expect(error("8/8/8/8/8/8/8 w - - 0 1")).toMatch(/has 7/);
    expect(error("8/8/8/8/8/8/8/7 w - - 0 1")).toMatch(/Rank 1/);
    expect(error("8/8/8/8/8/8/8/44 w - - 0 1")).toMatch(/Rank 1/);
    expect(error("9/8/8/8/8/8/8/8 w - - 0 1")).toMatch(/“9”/);
    expect(error("8/8/8/x7/8/8/8/8 w - - 0 1")).toMatch(/not a piece/);
    expect(error("8/8/8/8/8/8/8/8 x - - 0 1")).toMatch(/side to move/);
    expect(error("8/8/8/8/8/8/8/8 w qK - 0 1")).toMatch(/castling/);
    expect(error("8/8/8/8/8/8/8/8 w - e4 0 1")).toMatch(/en passant/);
    expect(error("8/8/8/8/8/8/8/8 w - - -1 1")).toMatch(/halfmove/);
    expect(error("8/8/8/8/8/8/8/8 w - - 0 0")).toMatch(/move number/);
  });

  it("does not load a readable position that cannot be played", () => {
    expect(checkFen(readFen("8/8/8/8/8/8/8/8 w - - 0 1"))).toEqual({ error: "Add a white king and a black king to continue." });
    expect(checkFen(readFen(START_FEN))).toHaveProperty("draft");
  });
});
