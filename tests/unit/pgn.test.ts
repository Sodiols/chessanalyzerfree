import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { positionsOf, terminalOf, timeClass, turnOf } from "@/domain/game";
import { buildGame, PgnError, readableComment, splitPgn, toGame } from "@/domain/pgn";
import { ANNOTATED, CUSTOM_BLACK, EN_PASSANT, FOOLS_MATE, REPETITION, STALEMATE } from "../fixtures/games";

const one = (pgn: string) => buildGame(splitPgn(pgn)[0]);
const fensOf = (pgn: string) => {
  const g = one(pgn);
  return positionsOf(g.startFen, g.moves);
};
const lichess = readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8");

describe("replay", () => {
  it("has five positions for the four-ply mate and restores the turn going back", () => {
    const fens = fensOf(FOOLS_MATE);
    expect(fens).toHaveLength(5);
    expect(turnOf(fens[3])).toBe("b");
    expect(terminalOf(fens[3])).toBeNull();
    expect(terminalOf(fens[4])).toEqual({ kind: "checkmate", winner: "b" });
    expect(new Chess(fens[4]).moves()).toHaveLength(0);
  });

  it("matches the final position Lichess reports for a full real game", () => {
    const game = one(lichess);
    expect(game.moves).toHaveLength(125);
    // lastFen from GET /game/export/q7ZvsdUF?lastFen=true, recorded 2026-12-30.
    expect(positionsOf(game.startFen, game.moves).at(-1)!.split(" ").slice(0, 5).join(" ")).toBe("8/p7/1p2n3/5k2/P1K2P2/1P6/3N4/8 b - - 14");
    expect(game.moves[0].clock).toBe(150);
    expect(game.white).toMatchObject({ name: "Lance5500", rating: 2389, title: "LM" });
    expect(game.playedAt).toBe("2017-12-28T23:52:30Z");
  });

  it("handles castling, comments, NAGs and side variations without merging them", () => {
    const game = one(ANNOTATED);
    expect(game.moves).toHaveLength(33);
    expect(game.moves[14]).toMatchObject({ san: "O-O", uci: "e1g1" });
    expect(game.moves[12].nags).toEqual([1]);
    expect(game.moves[31].nags).toEqual([4]);
    expect(readableComment(game.moves[0].comment)).toBe("my usual");
    expect(game.moves[0].clock).toBe(602);
    expect(game.moves[26].comment).toBe("a known sacrifice");
    expect(splitPgn(ANNOTATED)[0].variations).toBe(1);
    expect(game.pgn).toContain("(4... Qe7 5. O-O (5. d4 exd4) 5... d6)");
  });

  it("agrees with the chess.js PGN reader", () => {
    const chess = new Chess();
    chess.loadPgn(lichess);
    const fens = fensOf(lichess);
    expect(fens.at(-1)).toBe(chess.fen());
  });

  it("starts from a custom position with Black to move, odd numbering and underpromotion", () => {
    const game = one(CUSTOM_BLACK);
    expect(game.moves[0]).toMatchObject({ side: "b", moveNumber: 57, san: "g1=N", uci: "g2g1n", promotion: "n" });
    expect(game.moves[1]).toMatchObject({ side: "w", moveNumber: 58 });
    expect(game.completion).toBe("unconfirmed");
  });

  it("plays en passant", () => {
    const fens = fensOf(EN_PASSANT);
    expect(fens[5].split(" ")[0]).toBe("rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR");
  });

  it("recognizes stalemate, and does not call a repetition the end of play", () => {
    expect(terminalOf(fensOf(STALEMATE)[1])).toEqual({ kind: "draw", reason: "stalemate" });
    expect(terminalOf(fensOf(REPETITION).at(-1)!)).toBeNull();
  });
});

describe("reading files", () => {
  it("reads several games, a BOM and Windows line endings", () => {
    const text = "\uFEFF" + [FOOLS_MATE, ANNOTATED, EN_PASSANT].join("\n\n").replace(/\n/g, "\r\n");
    const games = splitPgn(text);
    expect(games).toHaveLength(3);
    expect(games.map((g) => buildGame(g).moves.length)).toEqual([4, 33, 6]);
  });

  it("splits games without headers or blank lines between them", () => {
    expect(splitPgn("1. e4 e5 1-0 1. d4 d5 0-1")).toHaveLength(2);
    expect(splitPgn(`[White "A"]\n1. e4\n[White "B"]\n1. d4`).map((g) => g.headers.White)).toEqual(["A", "B"]);
  });

  it("accepts zero castling and compact move numbers", () => {
    expect(one("1.e4 e5 2.Nf3 Nf6 3.Bc4 Bc5 4.0-0 0-0 *").moves.at(-1)!.san).toBe("O-O");
  });

  it("says where an illegal move is", () => {
    const text = `[White "A"]\n\n1. e4 e5\n2. Nf3 Ke4 *`;
    expect(() => one(text)).toThrow("Line 4: 2... Ke4 is not a legal move here.");
    try {
      one(text);
    } catch (e) {
      expect((e as PgnError).ply).toBe(4);
    }
  });

  it.each([
    ["1. e4 {never closed", /closing brace/],
    ["1. e4 (1. d4", /closing bracket/],
    ["1. e4 -- 2. d4 *", /not a legal move/],
    [`[Variant "Atomic"]\n1. e4 *`, /not supported/],
    [`[SetUp "1"]\n[FEN "not a fen"]\n1. e4 *`, /starting position is not valid/],
    [`[White "A"]\n[Result "1-0"]\n1-0`, /no moves/],
    [`[White broken]\n1. e4`, /header tag/],
  ])("rejects %j", (text, message) => {
    expect(() => one(text)).toThrow(message);
  });

  it("keeps missing fields unknown", () => {
    const g = one(`[White "?"]\n[Date "????.??.??"]\n[WhiteElo "?"]\n[TimeControl "-"]\n1. e4 *`);
    expect(g).toMatchObject({ playedAt: undefined, timeControl: undefined, termination: undefined });
    expect(g.white.rating).toBeUndefined();
    expect(g.moves[0].clock).toBeUndefined();
  });
});

describe("identity", () => {
  it("ignores formatting and comments but keeps distinct games apart", async () => {
    const id = async (pgn: string) => (await toGame(one(pgn), { source: "pgn" })).id;
    const plain = await id(FOOLS_MATE);
    expect(await id(FOOLS_MATE.replace("e5 2.", "e5 {hello}\n2."))).toBe(plain);
    expect(await id(FOOLS_MATE.replace("Ann", "Zoe"))).not.toBe(plain);
  });

  it("groups time controls", () => {
    expect(["60+1", "180+2", "600", "1800+20", "1/86400", undefined].map(timeClass)).toEqual(["bullet", "blitz", "rapid", "classical", "daily", "unknown"]);
  });
});
