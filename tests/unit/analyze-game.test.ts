import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { positionsOf, uciToMove } from "@/domain/game";
import { analyzeGame, cacheKey, cachedSearch } from "@/features/analysis/analyze-game";
import { EngineAborted, EngineFailure, type ChessEngine, type SearchRequest, type SearchResult } from "@/features/analysis/engine/types";
import { makeBook } from "@/features/openings/book";
import { FAST, load, memory } from "../helpers";
import openings from "@/features/openings/openings.json";
import { REPETITION } from "../fixtures/games";

const none = () => false;

class ScriptedEngine implements ChessEngine {
  build = "scripted";
  calls: SearchRequest[] = [];
  constructor(private reply: (r: SearchRequest, call: number) => SearchResult) {}
  async initialize() {}
  newGame() {}
  stop() {}
  dispose() {}
  async analyzePosition(r: SearchRequest) {
    if (r.signal?.aborted) throw new EngineAborted();
    this.calls.push(r);
    return this.reply(r, this.calls.length);
  }
}
const firstMove = (r: SearchRequest): SearchResult => {
  const chess = new Chess(r.startFen);
  r.moves.forEach((m) => chess.move(uciToMove(m)));
  const uci = r.searchMoves?.[0] ?? chess.moves({ verbose: true })[0].lan;
  return { lines: [{ rank: 1, depth: r.depth, score: { type: "cp", value: 10 }, pv: [uci] }], depth: r.depth, reachedTarget: true, bestMove: uci, elapsedMs: 1 };
};

describe("game analysis", () => {
  it("keeps finished work on cancel and continues from the cache", async () => {
    const game = await load(REPETITION);
    const cache = memory();
    const abort = new AbortController();
    const engine = new ScriptedEngine((r, n) => (n === 4 && abort.abort(), firstMove(r)));
    const partial = await analyzeGame({ engine, cache, game, profile: FAST, signal: abort.signal, inBook: none });
    expect(partial.status).toBe("partial");
    expect(partial.evals.filter(Boolean)).toHaveLength(4);
    expect(partial.evals[5]).toBeUndefined();
    expect(partial.assessments[6]).toMatchObject({ loss: null, label: null });
    const again = new ScriptedEngine(firstMove);
    const full = await analyzeGame({ engine: again, cache, game, profile: FAST, signal: new AbortController().signal, inBook: none });
    expect(full.status).toBe("complete");
    expect(again.calls).toHaveLength(5);
  });

  it("shares the work between engines and comes to the same result", async () => {
    const game = await load(REPETITION);
    const settings = { game, profile: FAST, inBook: none };
    const alone = await analyzeGame({ ...settings, engine: new ScriptedEngine(firstMove), cache: memory(), signal: new AbortController().signal });
    const team = [new ScriptedEngine(firstMove), new ScriptedEngine(firstMove), new ScriptedEngine(firstMove)];
    const seen: number[] = [];
    const together = await analyzeGame({ ...settings, engine: team[0], helpers: team.slice(1), cache: memory(), signal: new AbortController().signal, onProgress: (p) => p.stage === "positions" && seen.push(p.done) });
    expect({ ...together, updatedAt: "" }).toEqual({ ...alone, updatedAt: "" });
    expect(team.every((e) => e.calls.length > 0)).toBe(true);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("loses nothing when a helper breaks, and reports it when the main engine does", async () => {
    const game = await load(REPETITION);
    const broken = () => new ScriptedEngine(() => { throw new EngineFailure("no memory"); });
    const main = new ScriptedEngine(firstMove);
    const signal = new AbortController().signal;
    const result = await analyzeGame({ engine: main, helpers: [broken(), broken()], cache: memory(), game, profile: FAST, signal, inBook: none });
    expect(result.status).toBe("complete");
    expect(result.evals.every(Boolean)).toBe(true);
    await expect(analyzeGame({ engine: broken(), helpers: [new ScriptedEngine(firstMove)], cache: memory(), game, profile: FAST, signal, inBook: none })).rejects.toBeInstanceOf(EngineFailure);
  });

  it("sends the whole history so repetitions are visible, and caches them separately", async () => {
    const game = await load(REPETITION);
    const engine = new ScriptedEngine(firstMove);
    await analyzeGame({ engine, cache: memory(), game, profile: FAST, signal: new AbortController().signal, inBook: none });
    expect(engine.calls).toHaveLength(9);
    expect(engine.calls[8].moves).toHaveLength(8);
  });

  it("invalidates the cache when the build or settings change", () => {
    const r = { startFen: "f", moves: ["e2e4"], depth: 12, moveTimeMs: 1, multiPv: 1 };
    const keys = [cacheKey("a", r), cacheKey("b", r), cacheKey("a", { ...r, depth: 16 }), cacheKey("a", { ...r, multiPv: 3 }), cacheKey("a", { ...r, searchMoves: ["e2e4"] }), cacheKey("a", { ...r, moves: [] })];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("retries once after a crash and never caches a failure", async () => {
    const cache = memory();
    const engine = new ScriptedEngine((r, n) => {
      if (n === 1) throw new EngineFailure("crash");
      return firstMove(r);
    });
    const r = { startFen: positionsOf("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", [])[0], moves: [], depth: 3, moveTimeMs: 1, multiPv: 1 };
    expect((await cachedSearch(engine, cache, r)).depth).toBe(3);
    const broken = new ScriptedEngine(() => {
      throw new EngineFailure("crash");
    });
    await expect(cachedSearch(broken, memory(), r)).rejects.toBeInstanceOf(EngineFailure);
  });
});

describe("opening book", () => {
  const book = makeBook(openings as never);
  const fens = async (pgn: string) => {
    const g = await load(pgn);
    return positionsOf(g.startFen, g.moves);
  };
  it("recognizes transpositions and keeps the deepest name", async () => {
    const direct = book.find(await fens("1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 *"))!;
    const transposed = book.find(await fens("1. c4 e6 2. Nc3 Nf6 3. d4 Bb4 *"))!;
    expect(direct.name).toContain("Nimzo-Indian");
    expect(transposed.name).toBe(direct.name);
  });
  it("keeps the name after the game leaves theory and finds nothing in an odd position", async () => {
    expect(book.find(await fens("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4 h5 7. a4 a5 *"))!.name).toContain("Najdorf");
    expect(book.has("8/8/8/8/8/8/8/K1k5 w - - 0 1")).toBe(false);
  });
});
