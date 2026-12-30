import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { positionsOf } from "@/domain/game";
import { buildGame, splitPgn } from "@/domain/pgn";
import { analyzeGame } from "@/features/analysis/analyze-game";
import { PROFILES } from "@/features/analysis/profiles";
import { gameSummary, KEEP_ALL, makeSnapshot, moveName, SHARE_DEFAULT, snapshotSchema, timeUse, toJson, toPgn } from "@/features/reports/snapshot";
import { ANNOTATED, CUSTOM_BLACK } from "../fixtures/games";
import { load, memory, scripted } from "../helpers";

const reparse = (pgn: string) => buildGame(splitPgn(pgn)[0]);
const analyzed = async (pgn: string) => {
  const game = await load(pgn);
  // White is winning until Black's 16th move, which throws the game away.
  const engine = scripted((r) => (r.moves.length >= 32 ? 900 : 20));
  const analysis = await analyzeGame({ engine, cache: memory(), game, profile: PROFILES.quick, signal: new AbortController().signal, inBook: () => false });
  return { game, analysis };
};

describe("PGN export", () => {
  it("round-trips through both parsers with comments, clocks, glyphs and variations", async () => {
    const { game, analysis } = await analyzed(ANNOTATED);
    const text = toPgn(game, analysis, KEEP_ALL);
    const back = reparse(text);
    expect(back.moves.map((m) => m.uci)).toEqual(game.moves.map((m) => m.uci));
    expect(back.white).toEqual(game.white);
    expect(back.moves[0].clock).toBe(602);
    expect(back.moves[0].comment).toContain("my usual");
    expect(back.moves[26].comment).toContain("a known sacrifice");
    expect(back.intro).toBe("Opening remark");
    expect(back.moves[7].variations![0]).toBe("(4... Qe7 5. O-O (5. d4 exd4) 5... d6)");
    expect(back.moves[12].nags).toContain(1);
    expect(back.moves[31].nags).toEqual([4]);
    expect(text).toMatch(/\[%eval 0\.20\]/);
    expect(text.split("\n").every((l) => l.length < 256)).toBe(true);
    const chess = new Chess();
    chess.loadPgn(text);
    expect(chess.fen()).toBe(positionsOf(game.startFen, game.moves).at(-1));
  });

  it("keeps a custom start and Black's first move", async () => {
    const game = await load(CUSTOM_BLACK);
    const text = toPgn(game, null, KEEP_ALL);
    expect(text).toContain('[SetUp "1"]');
    expect(text).toContain("57... g1=N 58. Kd4 Nf3+ *");
    expect(reparse(text).startFen).toBe(game.startFen);
  });

  it("cannot be broken by names or comments", async () => {
    const game = await load(`[White "Quote \\" and \\\\ slash"]\n[Result "1-0"]\n\n1. e4 {brace ; and (paren} e5 1-0`);
    const back = reparse(toPgn({ ...game, moves: game.moves.map((m) => ({ ...m, comment: "x } 1. d4 {" })) }, null, KEEP_ALL));
    expect(back.white.name).toBe('Quote " and \\ slash');
    expect(back.moves).toHaveLength(2);
  });
});

describe("snapshots", () => {
  it("removes names, dates, comments, clocks and links by default", async () => {
    const { game, analysis } = await analyzed(ANNOTATED);
    const linked = { ...game, url: "https://lichess.org/abcdefgh" };
    const all = [JSON.stringify(makeSnapshot(linked, analysis, null, SHARE_DEFAULT)), toPgn(linked, analysis, SHARE_DEFAULT), toJson(linked, analysis, null, SHARE_DEFAULT)];
    for (const text of all) for (const secret of ["Mira", "Holt", "Jonas", "my usual", "2025", "lichess.org", "1640", "%clk", "Opening remark", "Qe7 5. O-O"]) expect(text).not.toContain(secret);
  });

  it("is valid, names moves correctly and summarizes facts", async () => {
    const { game, analysis } = await analyzed(ANNOTATED);
    const s = snapshotSchema.parse(JSON.parse(JSON.stringify(makeSnapshot(game, analysis, { eco: "C54", name: "Italian Game" }, KEEP_ALL))));
    expect(moveName(s, 32)).toBe("16... f6");
    expect(gameSummary(s)[0]).toBe("Mira Holt won in 17 moves.");
    expect(gameSummary(s)[1]).toContain("16... f6");
    const custom = makeSnapshot(await load(CUSTOM_BLACK), null, null, KEEP_ALL);
    expect([moveName(custom, 1), moveName(custom, 2), moveName(custom, 3)]).toEqual(["57... g1=N", "58. Kd4", "58... Nf3+"]);
  });

  it("uses clocks only when every move has one", async () => {
    const clocked = `[TimeControl "60+1"]\n1. e4 {[%clk 0:01:00]} e5 {[%clk 0:01:00]} 2. Nf3 {[%clk 0:00:51]} Nc6 {[%clk 0:00:58]} 3. Bc4 {[%clk 0:00:50]} Bc5 {[%clk 0:00:30]} *`;
    const s = makeSnapshot(await load(clocked), null, null, KEEP_ALL);
    expect(timeUse(s)!.map((u) => [u.ply, u.side, u.seconds])).toEqual([[3, "w", 10], [4, "b", 3], [5, "w", 2], [6, "b", 29]]);
    expect(timeUse(makeSnapshot(await load(ANNOTATED), null, null, KEEP_ALL))).toBeNull();
  });
});
