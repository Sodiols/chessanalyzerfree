import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { START_FEN } from "@/domain/game";
import { buildGame, splitPgn } from "@/domain/pgn";
import { treePgn, type PgnInfo } from "@/features/studio/gameplay/pgn";
import { addMove, cut, lineGame, newTree, promoteLine, spotAt, tipOf, treeSchema, type GameTree } from "@/features/studio/gameplay/tree";
import { playReducer, startPlay, type PlayAction, type PlayState } from "@/features/studio/gameplay/use-play";

const run = (fen: string, ...actions: (PlayAction | string)[]): PlayState => actions.reduce((s: PlayState, a) => playReducer(s, typeof a === "string" ? { type: "play", uci: a } : a), startPlay(newTree(fen)));
const sans = (s: PlayState) => lineGame(s.tree, tipOf(s.tree)).moves.map((m) => m.san);
const INFO: PgnInfo = { event: "Test", white: "You", black: "Stockfish", result: "*", date: "2027-01-02T10:00:00.000Z" };
const back = (tree: GameTree, info = INFO) => buildGame(splitPgn(treePgn(tree, info))[0]);

describe("playing by the rules", () => {
  it("alternates turns from either side and refuses what is illegal", () => {
    const s = run("4k3/8/8/8/8/8/4P3/4K3 b - - 0 7", "e2e4", "e8e7", "e7e6", "e2e4");
    expect(sans(s)).toEqual(["Ke7", "e4"]);
    expect(lineGame(s.tree, s.at).moves.map((m) => [m.moveNumber, m.side])).toEqual([[7, "b"], [8, "w"]]);
    // A pinned piece may not open its king.
    expect(sans(run("4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1", "e2a2"))).toEqual([]);
  });

  it("castles, takes en passant and promotes to any piece", () => {
    expect(sans(run("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "e1g1", "e8c8"))).toEqual(["O-O", "O-O-O"]);
    expect(sans(run("r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1", "e1g1"))).toEqual([]);
    expect(sans(run("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2", "e5d6"))).toEqual(["exd6"]);
    for (const [piece, san] of [["q", "a8=Q+"], ["r", "a8=R+"], ["b", "a8=B"], ["n", "a8=N"]]) expect(sans(run("4k3/P7/8/8/8/8/8/4K3 w - - 0 1", `a7a8${piece}`))).toEqual([san]);
  });

  it("ends the game by rule and then takes no more moves", () => {
    const mate = run("7k/8/5QK1/8/8/8/8/8 w - - 0 1", "f6g7", "h8g7");
    expect(spotAt(mate.tree, mate.at).ending).toEqual({ result: "1-0", by: "checkmate" });
    expect(sans(mate)).toEqual(["Qg7#"]);
    const ending = (fen: string, ...moves: string[]) => (({ tree, at }) => spotAt(tree, at).ending)(run(fen, ...moves));
    expect(ending("7k/8/6K1/5Q2/8/8/8/8 w - - 0 1", "f5f7")).toEqual({ result: "1/2-1/2", by: "stalemate" });
    expect(ending("7k/8/6K1/8/8/8/6n1/6B1 b - - 0 1", "g2e1")).toBeNull();
    expect(ending("7k/8/8/8/8/8/6pK/8 w - - 0 1", "h2g2")).toEqual({ result: "1/2-1/2", by: "insufficient" });
    expect(ending("7k/8/8/8/8/8/R7/K7 w - - 149 90", "a2b2")).toEqual({ result: "1/2-1/2", by: "seventy-five" });
  });

  it("counts repetitions over the whole game, and over the moves before it", () => {
    const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];
    const twice = run(START_FEN, ...shuffle);
    expect(spotAt(twice.tree, twice.at).claim).toBeNull();
    const thrice = run(START_FEN, ...shuffle, ...shuffle);
    expect(spotAt(thrice.tree, thrice.at)).toMatchObject({ claim: "threefold", ending: null });
    const five = run(START_FEN, ...shuffle, ...shuffle, ...shuffle, ...shuffle, "e2e4");
    expect(spotAt(five.tree, five.at).ending).toEqual({ result: "1/2-1/2", by: "fivefold" });
    expect(sans(five)).toHaveLength(16);
    const known = startPlay(newTree(START_FEN, shuffle));
    const s = shuffle.reduce((a, uci) => playReducer(a, { type: "play", uci }), known);
    expect(spotAt(s.tree, s.at).claim).toBe("threefold");
    const fifty = run("7k/8/8/8/8/8/R7/K7 w - - 99 90", "a2b2");
    expect(spotAt(fifty.tree, fifty.at).claim).toBe("fifty");
  });
});

describe("history", () => {
  it("undoes and redoes, also one whole turn at a time", () => {
    const s = run(START_FEN, "e2e4", "e7e5", "g1f3");
    const one = playReducer(s, { type: "undo" });
    expect(sans(one)).toEqual(["e4", "e5"]);
    expect(sans(playReducer(one, { type: "redo" }))).toEqual(["e4", "e5", "Nf3"]);
    // White plays the computer, which has answered already.
    const full = run(START_FEN, "e2e4", "e7e5", "g1f3", "b8c6", { type: "undo", until: "w" });
    expect(sans(full)).toEqual(["e4", "e5"]);
    expect(sans(playReducer(full, { type: "redo", until: "w" }))).toEqual(["e4", "e5", "Nf3", "Nc6"]);
    // While it is thinking, only the own move comes back.
    expect(sans(run(START_FEN, "e2e4", "e7e5", "g1f3", { type: "undo", until: "w" }))).toEqual(["e4", "e5"]);
  });

  it("can take back a game that was opened again", () => {
    const { tree } = run(START_FEN, "e2e4", "e7e5", "g1f3");
    const again = playReducer(playReducer(startPlay(tree), { type: "undo" }), { type: "undo" });
    expect(sans(again)).toEqual(["e4"]);
  });

  it("looking back changes nothing, and another move there becomes a variation", () => {
    const s = run(START_FEN, "e2e4", "e7e5", { type: "step", by: -1 });
    expect(sans(s)).toEqual(["e4", "e5"]);
    const varied = playReducer(s, { type: "play", uci: "c7c5" });
    expect(sans(varied)).toEqual(["e4", "e5"]);
    expect(varied.tree.nodes).toHaveLength(3);
    expect(sans({ ...varied, tree: promoteLine(varied.tree, varied.at) })).toEqual(["e4", "c5"]);
    expect(sans(playReducer(varied, { type: "cut", id: varied.at }))).toEqual(["e4", "e5"]);
    // Walking into the same move again adds nothing.
    expect(run(START_FEN, "e2e4", { type: "edge", end: false }, "e2e4").tree.nodes).toHaveLength(1);
  });

  it("ignores a move meant for another position", () => {
    const s = run(START_FEN, "e2e4");
    expect(playReducer(s, { type: "play", uci: "e7e5", from: 0 })).toBe(s);
    expect(playReducer(s, { type: "play", uci: "e7e4", from: 1 })).toBe(s);
    const answered = playReducer(s, { type: "play", uci: "e7e5", from: 1, main: true });
    expect(playReducer(answered, { type: "play", uci: "e7e5", from: 1, main: true })).toBe(answered);
  });

  it("restarts from the original position and can bring the old game back", () => {
    const fen = "4k3/8/8/8/8/8/4P3/4K3 b - - 3 7";
    const s = run(fen, "e8e7", "e2e4", { type: "restart" });
    expect(s.tree).toEqual(newTree(fen));
    expect(sans(playReducer(s, { type: "undo" }))).toEqual(["Ke7", "e4"]);
  });

  it("stops after resigning until it is taken back", () => {
    const s = run(START_FEN, "e2e4", { type: "end", ending: { result: "0-1", by: "resignation" } }, "e7e5");
    expect(sans(s)).toEqual(["e4"]);
    expect(playReducer(s, { type: "undo" }).end).toBeNull();
  });
});

describe("PGN", () => {
  it("comes back from the importer with the custom start, Black to move and the move number", () => {
    const { tree } = run("8/2k5/8/8/8/2K5/P5p1/8 b - - 4 57", "g2g1n", "c3d4", "g1f3");
    const text = treePgn(tree, { ...INFO, result: "0-1" });
    expect(text).toContain('[SetUp "1"]\n[FEN "8/2k5/8/8/8/2K5/P5p1/8 b - - 4 57"]');
    expect(text).toContain("57... g1=N 58. Kd4 Nf3+ 0-1");
    const game = back(tree, { ...INFO, result: "0-1" });
    expect(game).toMatchObject({ startFen: tree.startFen, result: "0-1", white: { name: "You" } });
    expect(game.moves.map((m) => m.uci)).toEqual(["g2g1n", "c3d4", "g1f3"]);
  });

  it("writes nested variations in the place where other programs expect them", () => {
    let t = newTree(START_FEN);
    const add = (at: number, ...moves: string[]) => moves.reduce((id, uci) => {
      const r = addMove(t, id, uci)!;
      t = r.tree;
      return r.id;
    }, at);
    add(0, "e2e4", "e7e5", "g1f3");
    add(1, "c7c5", "g1f3", "d7d6");
    add(4, "b1c3", "b8c6");
    add(0, "d2d4");
    const text = treePgn(t, INFO);
    expect(text).toContain("1. e4 (1. d4) 1... e5 (1... c5 2. Nf3 (2. Nc3 Nc6) 2... d6) 2. Nf3 *");
    expect(text).not.toContain("SetUp");
    expect(back(t).moves.map((m) => m.san)).toEqual(["e4", "e5", "Nf3"]);
    expect(back(t).moves[1].variations).toEqual(["(1... c5 2. Nf3 (2. Nc3 Nc6) 2... d6)"]);
    const chess = new Chess();
    chess.loadPgn(text);
    expect(chess.history()).toEqual(["e4", "e5", "Nf3"]);
  });

  it("keeps the en passant square of the start", () => {
    const fen = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2";
    const { tree } = run(fen, "e5d6");
    expect(treePgn(tree, INFO)).toContain(`[FEN "${fen}"]`);
    expect(back(tree).moves[0].san).toBe("exd6");
  });
});

it("refuses a stored tree that does not fit together", () => {
  const { tree } = run(START_FEN, "e2e4", "e7e5");
  expect(treeSchema.safeParse(tree).success).toBe(true);
  expect(treeSchema.safeParse({ ...tree, children: [2] }).success).toBe(false);
  expect(treeSchema.safeParse({ ...tree, children: [9] }).success).toBe(false);
  expect(treeSchema.safeParse(cut(tree, 1)).success).toBe(true);
});
