import { afterAll, describe, expect, it } from "vitest";
import { analyzeGame } from "@/features/analysis/analyze-game";
import { PROFILES } from "@/features/analysis/profiles";
import { load, memory } from "../helpers";
import { nodeEngine } from "../node-engine";
import { lineToSan } from "@/domain/game";
import { EngineAborted } from "@/features/analysis/engine/types";
import { makeBook } from "@/features/openings/book";
import openings from "@/features/openings/openings.json";
import { FOOLS_MATE } from "../fixtures/games";

describe("real engine", () => {
  const engine = nodeEngine();
  afterAll(() => engine.dispose());
  const signal = new AbortController().signal;

  it("finds the mate for Black, with the right sign, and stops at checkmate", async () => {
    const game = await load(FOOLS_MATE);
    const book = makeBook(openings as never);
    const a = await analyzeGame({ engine, cache: memory(), game, profile: PROFILES.quick, signal, inBook: book.has });
    expect(a.evals[3]!.lines[0]).toMatchObject({ score: { type: "mate", value: -1 }, pv: ["d8h4"] });
    expect(a.evals[4]).toMatchObject({ lines: [], terminal: { kind: "checkmate", winner: "b" } });
    expect(a.assessments[2]).toMatchObject({ label: "blunder", allowedMate: true });
    expect(a.assessments[3].loss).toBe(0);
  });

  it("restricts the root, returns legal lines, and cancels quickly", async () => {
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const three = await engine.analyzePosition({ startFen: start, moves: [], depth: 10, moveTimeMs: 3000, multiPv: 3 });
    expect(three.lines).toHaveLength(3);
    for (const l of three.lines) expect(lineToSan(start, l.pv)).toHaveLength(l.pv.length);
    const only = await engine.analyzePosition({ startFen: start, moves: [], depth: 8, moveTimeMs: 3000, multiPv: 1, searchMoves: ["a2a3"] });
    expect(only.bestMove).toBe("a2a3");
    const abort = new AbortController();
    const long = engine.analyzePosition({ startFen: start, moves: [], depth: 60, moveTimeMs: 60_000, multiPv: 1, signal: abort.signal });
    await new Promise((r) => setTimeout(r, 200));
    const t = performance.now();
    abort.abort();
    await expect(long).rejects.toBeInstanceOf(EngineAborted);
    expect(performance.now() - t).toBeLessThan(1500);
    expect((await engine.analyzePosition({ startFen: start, moves: [], depth: 6, moveTimeMs: 2000, multiPv: 1 })).bestMove).toMatch(/^[a-h]/);
  });
});
