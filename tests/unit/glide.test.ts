import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { glides } from "@/components/glide";
import { START_FEN } from "@/domain/game";

const after = (fen: string, ...moves: string[]) => {
  const chess = new Chess(fen);
  for (const m of moves) chess.move(m);
  return chess.fen();
};
const path = (a: string, b: string) => glides(a, b).map((g) => `${g.piece} ${g.from}${g.to}`).sort();
/** What a step forward and the same step back should move. */
const both = (fen: string, move: string, there: string[], back: string[]) => {
  expect(path(fen, after(fen, move)), move).toEqual(there);
  expect(path(after(fen, move), fen), `${move} back`).toEqual(back);
};

describe("which pieces glide", () => {
  it("moves only the piece that was played, in both directions", () => {
    both(START_FEN, "Nf3", ["wN g1f3"], ["wN f3g1"]);
    both(after(START_FEN, "e4", "d5"), "exd5", ["wP e4d5"], ["wP d5e4"]);
    both(after(START_FEN, "e4", "a6", "e5", "d5"), "exd6", ["wP e5d6"], ["wP d6e5"]);
  });
  it("moves king and rook together", () => both("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "O-O-O", ["wK e1c1", "wR a1d1"], ["wK c1e1", "wR d1a1"]));
  it("carries a pawn into the piece it becomes", () => {
    both("3r3k/2P5/8/8/8/8/8/K7 w - - 0 1", "cxd8=N", ["wN c7d8"], ["wP d8c7"]);
    both("7k/2P5/8/8/8/2Q5/8/K7 w - - 0 1", "c8=Q+", ["wQ c7c8"], ["wP c8c7"]);
  });
  it("does nothing for the same position", () => expect(glides(START_FEN, START_FEN)).toEqual([]));
});
