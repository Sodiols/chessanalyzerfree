import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { positionsOf, START_FEN, type Game } from "@/domain/game";
import { buildGame, splitPgn } from "@/domain/pgn";
import { assessMove, type Assessment } from "@/domain/scoring";
import { challengesOf, progressOf, succeeded, weaknesses } from "@/features/continue/challenges";
import { headline, numbersAfter, pairOf, resultWord } from "@/features/continue/compare";
import { continuationPgn } from "@/features/continue/export";
import { again, branchBefore, branchHere, canContinue, createContinuation, NO_HELP, readContinuation, startMove, wasHelped, type Continuation } from "@/features/continue/record";
import { ownGames } from "@/features/statistics/stats";
import { deleteGame, openStore } from "@/features/storage/store";
import { spotAt, tipOf, wholeGame } from "@/features/studio/gameplay/tree";
import { playReducer, startPlay } from "@/features/studio/gameplay/use-play";
import { load } from "../helpers";
import { ANNOTATED, CUSTOM_BLACK, EN_PASSANT, FOOLS_MATE, STALEMATE } from "../fixtures/games";
import { labelled } from "../fixtures/labels";

const BACK = { ply: 3, side: "w", scroll: 0 } as const;
const ucis = (g: Game, n: number) => g.moves.slice(0, n).map((m) => m.uci);
const start = (g: Game, ply: number, rest: Partial<Continuation> = {}) => ({ ...createContinuation(g, branchBefore(g, ply), { mode: "real", player: g.moves[ply - 1].side, level: 2 }, BACK), ...rest });
/** Plays moves into a continuation the way the screen does. */
const play = (c: Continuation, ...moves: string[]): Continuation => {
  const s = moves.reduce((a, uci) => playReducer(a, { type: "play", uci, main: true }), startPlay(c.tree));
  const { ending } = spotAt(s.tree, tipOf(s.tree));
  return { ...c, tree: s.tree, at: s.at, result: ending };
};

describe("where play begins", () => {
  it("here is the position on the board, a retry is the one before the move, for every ply", async () => {
    const game = await load(ANNOTATED);
    const fens = positionsOf(game.startFen, game.moves);
    for (let ply = 0; ply <= game.moves.length; ply++) expect(branchHere(game, ply, ucis(game, ply)).fen, `here ${ply}`).toBe(fens[ply]);
    for (const { ply, san } of game.moves) {
      const branch = branchBefore(game, ply);
      expect(branch.fen, `retry ${ply}`).toBe(fens[ply - 1]);
      expect(branch).toMatchObject({ ply: ply - 1, replaced: { san } });
      expect(branch.fen.split(" ")[1]).toBe(game.moves[ply - 1].side);
    }
  });

  it("keeps castling rights, en passant, custom starts and Black's first move", async () => {
    const castled = await load(ANNOTATED);
    expect(branchHere(castled, 14, ucis(castled, 14)).fen).toContain(" w KQkq ");
    expect(branchHere(castled, 15, ucis(castled, 15)).fen).toContain(" b kq ");
    const passing = await load(EN_PASSANT);
    const before = branchBefore(passing, 5);
    expect(before.fen).toContain(" w KQkq d6 ");
    expect(play(start(passing, 5), "e5d6").tree.nodes[0].san).toBe("exd6");
    const custom = await load(CUSTOM_BLACK);
    const first = start(custom, 1);
    expect(first.branchFen).toBe(custom.startFen);
    expect(startMove(first)).toBe(57);
    expect(play(first, "g2g1q").tree.nodes[0].san).toMatch(/^g1=Q/);
  });

  it("refuses positions where the game is over by rule, and allows a resigned one", async () => {
    const [mate, stale, resigned] = [await load(FOOLS_MATE), await load(STALEMATE), await load(ANNOTATED)];
    expect(canContinue(mate, ucis(mate, 4))).toBe(false);
    expect(canContinue(mate, ucis(mate, 3))).toBe(true);
    expect(canContinue(stale, ucis(stale, 1))).toBe(false);
    expect(canContinue(resigned, ucis(resigned, resigned.moves.length))).toBe(true);
  });

  it("counts repetitions over the moves of the original game", async () => {
    const game = await load(`[Result "1-0"]\n\n1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 1-0`);
    const c = play(createContinuation(game, branchHere(game, 6, ucis(game, 6)), { mode: "real", player: "w", level: 1 }, BACK), "f3g1", "f6g8");
    expect(spotAt(c.tree, tipOf(c.tree)).claim).toBe("threefold");
    expect(wholeGame(c.tree, tipOf(c.tree)).moves.map((m) => m.uci)).toEqual([...ucis(game, 6), "f3g1", "f6g8"]);
  });
});

describe("a stored continuation", () => {
  it("survives a restart and the deletion of its game, and leaves everything else alone", async () => {
    const { game, analysis } = labelled("labels");
    const store = await openStore("continue");
    await store.put("games", game);
    await store.put("analyses", analysis);
    const before = JSON.stringify([await store.all("games"), await store.all("analyses")]);
    const stats = JSON.stringify(ownGames([game], [analysis], () => null));
    await store.put("continuations", play(start(game, 10), "d4d8", "e1g1"));
    await store.put("continuations", again(start(game, 10)));
    store.close();
    const reopened = await openStore("continue");
    expect(JSON.stringify([await reopened.all("games"), await reopened.all("analyses")])).toBe(before);
    expect(JSON.stringify(ownGames(await reopened.all("games"), await reopened.all("analyses"), () => null))).toBe(stats);
    expect(await reopened.count("continuations")).toBe(2);
    await deleteGame(reopened, game.id);
    const rows = (await reopened.all("continuations")).map(readContinuation);
    expect(rows.every((r) => r?.original.gameId === game.id && r.original.moves.length === game.moves.length)).toBe(true);
    await reopened.remove("continuations", rows[0]!.id);
    expect(await reopened.count("continuations")).toBe(1);
  });

  it("is not opened when it is damaged", async () => {
    const good = play(start(await load(ANNOTATED), 7), "d2d3");
    expect(readContinuation(good)).not.toBeNull();
    expect(readContinuation({ ...good, version: 9 })).toBeNull();
    expect(readContinuation({ ...good, branchFen: START_FEN })).toBeNull();
    expect(readContinuation({ ...good, at: 40 })).toBeNull();
    expect(readContinuation({ ...good, tree: { ...good.tree, before: ["e2e5"] } })).toBeNull();
    expect(readContinuation({ ...good, original: { ...good.original, moves: ["a1a8"] } })).toBeNull();
    expect(readContinuation(undefined)).toBeNull();
  });

  it("starts again as a new record with a clean slate", async () => {
    const first = { ...play(start(await load(ANNOTATED), 7), "d2d3"), help: { ...NO_HELP, hints: 2 }, name: "A", switched: true };
    const second = again(first, { level: 3 });
    expect(second).toMatchObject({ level: 3, name: "", switched: false, help: NO_HELP, result: null, branchFen: first.branchFen });
    expect(second.tree.nodes).toEqual([]);
    expect(second.id).not.toBe(first.id);
    expect([wasHelped(first.help), wasHelped(second.help)]).toEqual([true, false]);
  });

  it("exports with the branch as its starting position", async () => {
    const c = play(start(await load(ANNOTATED), 7), "d2d3", "g8f6");
    const text = continuationPgn(c);
    expect(text).toContain(`[FEN "${c.branchFen}"]`);
    expect(text).toContain("Mira Holt – Jonas Pell, which ended 1-0");
    const back = buildGame(splitPgn(text)[0]);
    expect(back.startFen).toBe(c.branchFen);
    expect(back.moves.map((m) => m.san)).toEqual(["d3", "Nf6"]);
    expect([back.white.name, back.black.name]).toEqual(["You", "Stockfish, Casual"]);
  });
});

describe("comparing", () => {
  it("lines both games up from the branch and finds where they part", async () => {
    const game = await load(FOOLS_MATE);
    const c = play(start(game, 3), "g2g4", "b8c6", "a2a3");
    const pair = pairOf(c);
    expect(pair).toMatchObject({ branch: 2, parted: 2, steps: 3 });
    expect(pair.originalFens.slice(0, 4)).toEqual(pair.mineFens.slice(0, 4));
    expect(pair.original.moves.at(-1)!.san).toBe("Qh4#");
    expect(pair.mine.white.name).toBe("You");
    expect(pairOf(play(start(game, 3), "g2g4", "d8h4")).parted).toBeNull();
    expect(pairOf(play(start(game, 3), "g2g4")).parted).toBe(2);
    expect(pairOf(play(start(game, 1), "e2e4")).parted).toBe(1);
  });

  it("only says what the two results say", () => {
    const say = (original: Game["result"], result: "1-0" | "0-1" | "1/2-1/2", player: "w" | "b" | null = "w", switched = false) => headline({ original: { result: original }, result: { result, by: "checkmate" }, player, switched } as Continuation);
    expect(say("0-1", "1-0")).toBe("From a loss to a win.");
    expect(say("1-0", "0-1", "b")).toBe("From a loss to a win.");
    expect(say("0-1", "1/2-1/2")).toBe("You saved the position.");
    expect(say("1/2-1/2", "1-0")).toBe("A better result this time.");
    expect(say("1-0", "1-0")).toBe("You found another way to win.");
    for (const [then, now] of [["0-1", "0-1"], ["1-0", "0-1"], ["1-0", "1/2-1/2"]] as const) expect(say(then, now)).toBe("Try another approach.");
    expect(say("*", "1-0")).toBe("You won.");
    expect(say("0-1", "1-0", "w", true)).toBe("White wins this one.");
    expect(say("0-1", "1-0", null)).toBe("White wins this one.");
    expect([resultWord("1-0", "b"), resultWord("*", "b")]).toEqual(["Loss", "Not recorded"]);
  });

  it("counts only the decisions of one side after the branch", () => {
    const a = (ply: number, label: Assessment["label"], loss: number) => ({ ply, side: ply % 2 ? "w" : "b", label, loss }) as Assessment;
    const list = [a(1, "blunder", 0.5), a(2, "blunder", 0.5), a(3, "mistake", 0.15), a(4, "blunder", 0.4), a(5, "best", 0), a(7, "best", 0), a(9, "best", 0), a(11, "best", 0), a(13, "best", 0)];
    const numbers = numbersAfter(list, 2, "w");
    expect(numbers).toMatchObject({ mistakes: 1, blunders: 0, moves: 6 });
    expect(numbers.accuracy).toBeGreaterThan(85);
    expect(numbersAfter(list, 2, "b")).toEqual({ accuracy: null, mistakes: 0, blunders: 1, moves: 1 });
  });
});

describe("challenges", () => {
  /** White is a queen up and gives it away. */
  const made = async (score: number, after: number, rest: Partial<Assessment> = {}) => {
    const game: Game = { ...(await load(`[White "Me"]\n[Black "Them"]\n[Result "0-1"]\n\n1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. d4 Ng6 0-1`)), playerSide: "w" };
    const fens = positionsOf(game.startFen, game.moves);
    const line = (uci: string, value: number) => ({ rank: 1, depth: 18, score: { type: "cp" as const, value }, pv: [uci] });
    const base = assessMove({ move: game.moves[4], fenBefore: fens[4], fenAfter: fens[5], inBook: false });
    const assessments = game.moves.map((m) => ({ ...base, ply: m.ply, side: m.side, label: "good", confidence: "single" }) as Assessment);
    assessments[4] = { ...base, ply: 5, side: "w", label: "blunder", confidence: "verified", loss: 0.5, best: line("g1f3", score), played: line("h5e5", after), ...rest };
    return { game, analysis: { ...labelled("labels").analysis, gameId: game.id, assessments } };
  };

  it("come only from confirmed mistakes of the person in open positions", async () => {
    const kinds = async (...args: Parameters<typeof made>) => {
      const { game, analysis } = await made(...args);
      return challengesOf(game, analysis).map((c) => [c.kind, c.ply]);
    };
    expect(await kinds(600, -200)).toEqual([["convert", 5]]);
    expect(await kinds(50, -700)).toEqual([["better", 5]]);
    expect(await kinds(50, 20)).toEqual([]);
    expect(await kinds(-400, -900)).toEqual([]);
    expect(await kinds(600, -200, { confidence: "single" })).toEqual([]);
    expect(await kinds(600, -200, { label: "inaccuracy" })).toEqual([]);
    expect(await kinds(50, 0, { played: { rank: 1, depth: 18, score: { type: "mate", value: -3 }, pv: ["h5e5"] } })).toEqual([["mate", 5]]);
    const { game, analysis } = await made(600, -200);
    expect(challengesOf({ ...game, playerSide: undefined }, analysis)).toEqual([]);
    expect(challengesOf({ ...game, playerSide: "b" }, analysis)).toEqual([]);
    expect(challengesOf({ ...game, result: "1-0" }, analysis)).toEqual([]);
    expect(challengesOf({ ...game, result: "*" }, analysis)).toEqual([]);
    expect(challengesOf(game, { ...analysis, evalVersion: "old" })).toEqual([]);
  });

  it("are judged by their own goal and counted from the tries", async () => {
    const { game } = await made(600, -200);
    const id = `${game.id}#5`;
    const attempt = (kind: "convert" | "save" | "better", result: "1-0" | "0-1" | "1/2-1/2", rest: Partial<Continuation> = {}) => start(game, 5, { challenge: { id, kind }, result: { result, by: "resignation" }, ...rest });
    expect(succeeded(attempt("convert", "1/2-1/2"))).toBe(false);
    expect(succeeded(attempt("save", "1/2-1/2"))).toBe(true);
    expect(succeeded(attempt("better", "1/2-1/2"))).toBe(true);
    expect(succeeded(attempt("better", "0-1"))).toBe(false);
    expect(succeeded(attempt("convert", "1-0", { switched: true }))).toBeNull();
    expect(succeeded(attempt("convert", "1-0", { result: null }))).toBeNull();
    const tries = [attempt("convert", "0-1", { help: { ...NO_HELP, hints: 2 } }), attempt("convert", "1/2-1/2"), attempt("convert", "1-0", { help: { ...NO_HELP, hints: 1 }, level: 4, updatedAt: "2099-01-01T00:00:00.000Z" })];
    const helped = (c: Continuation) => wasHelped(c.help);
    expect(progressOf(id, tries, helped)).toEqual({ attempts: 3, successes: 1, unassisted: false, best: 1, level: 4, hints: 3, lastAt: "2099-01-01T00:00:00.000Z" });
    expect(progressOf(id, [...tries, attempt("convert", "1-0")], helped).unassisted).toBe(true);
    expect(weaknesses(tries)).toEqual([{ kind: "convert", failed: 2, tried: 3 }]);
    expect(weaknesses(tries.slice(0, 1))).toEqual([]);
  });
});
