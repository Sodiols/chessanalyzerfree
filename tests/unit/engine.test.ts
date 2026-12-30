import { afterEach, describe, expect, it, vi } from "vitest";
import { toWhite } from "@/domain/evaluation";
import { START_FEN } from "@/domain/game";
import { StockfishEngine } from "@/features/analysis/engine/stockfish";
import { EngineAborted, EngineFailure } from "@/features/analysis/engine/types";
import { LineCollector, parseBestMove, parseInfo } from "@/features/analysis/engine/uci";

describe("UCI parsing", () => {
  it("reads depth, rank, score and variation", () => {
    expect(parseInfo("info depth 12 seldepth 18 multipv 2 score cp 34 nodes 100 nps 5 time 3 pv e2e4 e7e5 g1f3", "w")).toEqual({ rank: 2, depth: 12, score: { type: "cp", value: 34 }, pv: ["e2e4", "e7e5", "g1f3"] });
  });
  it("normalizes to White once, including mates and bounds", () => {
    expect(parseInfo("info depth 9 score cp 50 pv e7e5", "b")!.score).toEqual({ type: "cp", value: -50 });
    expect(parseInfo("info depth 9 score mate 1 pv d8h4", "b")!.score).toEqual({ type: "mate", value: -1 });
    expect(parseInfo("info depth 9 score mate -2 pv d8h4", "b")!.score).toEqual({ type: "mate", value: 2 });
    expect(parseInfo("info depth 9 score cp 50 lowerbound pv e7e5", "b")!.bound).toBe("upper");
    expect(Object.is(toWhite({ type: "cp", value: 0 }, "b").value, 0)).toBe(true);
  });
  it("ignores lines without a variation and terminal scores", () => {
    expect(parseInfo("info depth 0 score mate 0", "w")).toBeNull();
    expect(parseInfo("info string NNUE evaluation", "w")).toBeNull();
    expect(parseInfo("info depth 5 currmove e2e4 currmovenumber 1", "w")).toBeNull();
    expect(parseBestMove("bestmove (none)")).toEqual({ bestMove: null });
    expect(parseBestMove("bestmove g2g1n ponder a1a2")).toEqual({ bestMove: "g2g1n" });
  });
  it("prefers exact scores over bounds at the same depth", () => {
    const c = new LineCollector();
    const line = (depth: number, value: number, bound?: "lower") => ({ rank: 1, depth, score: { type: "cp" as const, value }, bound, pv: ["e2e4"] });
    c.add(line(8, 10));
    expect(c.add(line(9, 60, "lower"))).toBe(false);
    c.add(line(9, 55));
    expect(c.lines()[0].score.value).toBe(55);
  });
});

/** Scripted worker: answers the handshake, and leaves searches to the test. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: ((e: object) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  answersStop = true;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(text: string) {
    this.sent.push(text);
    if (text === "uci") this.say("id name Fake\nuciok");
    if (text === "isready") this.say("readyok");
    if (text === "stop" && this.answersStop) this.say("bestmove a2a3");
  }
  say(data: string) {
    queueMicrotask(() => this.onmessage?.({ data }));
  }
  terminate() {
    this.terminated = true;
  }
}
const fake = () => {
  FakeWorker.all = [];
  return new StockfishEngine(() => new FakeWorker() as unknown as Worker);
};
const request = { startFen: START_FEN, moves: ["e2e4"], depth: 5, moveTimeMs: 1000, multiPv: 1 };
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("engine adapter", () => {
  afterEach(() => vi.useRealTimers());

  it("sends the start position with the move history and flips Black's score", async () => {
    const engine = fake();
    const result = engine.analyzePosition(request);
    await flush();
    const w = FakeWorker.all[0];
    expect(w.sent).toContain(`position fen ${START_FEN} moves e2e4`);
    expect(w.sent.at(-1)).toBe("go depth 5 movetime 1000");
    w.say("info depth 5 score cp -30 pv e7e5\nbestmove e7e5");
    expect(await result).toMatchObject({ bestMove: "e7e5", reachedTarget: true, lines: [{ score: { type: "cp", value: 30 } }] });
  });

  it("starts one worker for concurrent callers and runs one search at a time", async () => {
    const engine = fake();
    void engine.initialize();
    const a = engine.analyzePosition(request);
    const b = engine.analyzePosition({ ...request, moves: [] });
    await flush();
    const w = FakeWorker.all[0];
    expect(FakeWorker.all).toHaveLength(1);
    expect(w.sent.filter((s) => s.startsWith("go"))).toHaveLength(1);
    w.say("info depth 5 score cp 1 pv e7e5\nbestmove e7e5");
    await a;
    await flush();
    w.say("info depth 3 score cp 2 pv e2e4\nbestmove e2e4");
    expect((await b).reachedTarget).toBe(false);
  });

  it("drains the old bestmove on cancel so it cannot answer the next search", async () => {
    const engine = fake();
    const abort = new AbortController();
    const first = engine.analyzePosition({ ...request, signal: abort.signal });
    const second = engine.analyzePosition({ ...request, moves: [] });
    await flush();
    abort.abort();
    await expect(first).rejects.toBeInstanceOf(EngineAborted);
    await flush();
    FakeWorker.all[0].say("info depth 5 score cp 7 pv d2d4\nbestmove d2d4");
    expect((await second).bestMove).toBe("d2d4");
  });

  it("replaces a worker that ignores stop, and ignores its late messages", async () => {
    const engine = fake();
    const abort = new AbortController();
    const first = engine.analyzePosition({ ...request, signal: abort.signal });
    await flush();
    const old = FakeWorker.all[0];
    old.answersStop = false;
    vi.useFakeTimers();
    abort.abort();
    const rejected = expect(first).rejects.toBeInstanceOf(EngineAborted);
    await vi.advanceTimersByTimeAsync(2100);
    await rejected;
    vi.useRealTimers();
    expect(old.terminated).toBe(true);
    const next = engine.analyzePosition(request);
    await flush();
    old.say("bestmove h7h5");
    FakeWorker.all[1].say("info depth 5 score cp 0 pv c7c5\nbestmove c7c5");
    expect((await next).bestMove).toBe("c7c5");
  });

  it("recovers after a crash", async () => {
    const engine = fake();
    const first = engine.analyzePosition(request);
    await flush();
    FakeWorker.all[0].onerror?.({});
    await expect(first).rejects.toBeInstanceOf(EngineFailure);
    const next = engine.analyzePosition(request);
    await flush();
    FakeWorker.all[1].say("info depth 5 score cp 0 pv c7c5\nbestmove c7c5");
    expect((await next).bestMove).toBe("c7c5");
  });

  it("rejects everything after dispose", async () => {
    const engine = fake();
    const first = engine.analyzePosition(request);
    await flush();
    engine.dispose();
    await expect(first).rejects.toBeInstanceOf(EngineAborted);
    await expect(engine.analyzePosition(request)).rejects.toBeInstanceOf(EngineFailure);
  });
});
