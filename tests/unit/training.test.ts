import { afterAll, describe, expect, it } from "vitest";
import type { EngineLine } from "@/domain/evaluation";
import { positionsOf, type Game } from "@/domain/game";
import type { Assessment } from "@/domain/scoring";
import { analyzeGame } from "@/features/analysis/analyze-game";
import type { ChessEngine, SearchRequest } from "@/features/analysis/engine/types";
import { PROFILES } from "@/features/analysis/profiles";
import { candidates, makePuzzle, solutionIsLegal, type Candidate } from "@/features/training/generate";
import { addDays, buildQueue, INTERVALS, localDay, nextSchedule, progress } from "@/features/training/schedule";
import type { Attempt, Puzzle } from "@/features/training/types";
import { load, memory } from "../helpers";
import { nodeEngine } from "../node-engine";

const signal = new AbortController().signal;

describe("schedule", () => {
  const attempt = (id: string, outcome: Attempt["outcome"] = "first-try"): Attempt => ({ id, puzzleId: "p", at: "2026-03-01T12:00:00Z", outcome, hints: 0, tries: 1 });

  it("walks through the intervals and stops at the longest", () => {
    let today = "2026-01-01";
    let s = nextSchedule(undefined, attempt("0"), today);
    const gaps = [];
    for (let i = 1; i < 9; i++) {
      gaps.push((Date.parse(s.due) - Date.parse(today)) / 86_400_000);
      today = s.due;
      s = nextSchedule(s, attempt(String(i)), today);
    }
    expect(gaps).toEqual([...INTERVALS, 180]);
  });

  it("ignores the same submission twice", () => {
    const first = nextSchedule(undefined, attempt("a"), "2026-01-01");
    expect(nextSchedule(first, attempt("a"), "2026-01-02")).toBe(first);
  });

  it("does not reward early practice, repeats after help and restarts after failure", () => {
    const s = { puzzleId: "p", stage: 2, due: "2026-01-10", lastAttemptId: "x", lastAt: "" };
    expect(nextSchedule(s, attempt("b"), "2026-01-05")).toMatchObject({ stage: 2, due: "2026-01-10" });
    expect(nextSchedule(s, attempt("c", "with-help"), "2026-01-10")).toMatchObject({ stage: 2, due: "2026-01-17" });
    expect(nextSchedule(s, attempt("d", "failed"), "2026-01-05")).toMatchObject({ stage: 0, due: "2026-01-06" });
  });

  it("uses the person's calendar day across time zones, daylight saving and leap days", () => {
    const at = new Date("2026-03-01T03:30:00Z");
    expect(localDay(at, "America/New_York")).toBe("2026-02-28");
    expect(localDay(at, "Asia/Dhaka")).toBe("2026-03-01");
    expect(addDays("2026-03-07", 1)).toBe("2026-03-08");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("orders by frequency, cost and recency, and leaves out what is not due", () => {
    const p = (id: string, theme: Puzzle["theme"], loss: number, gameId = "g") => ({ id, theme, loss, gameId, confidence: "medium", createdAt: "2026-01-01T00:00:00Z" }) as Puzzle;
    const puzzles = [p("rare", "pin", 0.15), p("a", "fork", 0.15), p("b", "fork", 0.45), p("later", "fork", 0.5)];
    const queue = buildQueue(puzzles, [{ puzzleId: "later", stage: 1, due: "2026-02-01", lastAttemptId: "", lastAt: "" }], new Map([["g", "2026-01-01"]]), "2026-01-02");
    expect(queue.map((x) => x.id)).toEqual(["b", "a", "rare"]);
  });

  it("counts first-try success from the first attempt only", () => {
    const later = { ...attempt("2"), at: "2026-03-02T12:00:00Z" };
    expect(progress([later, attempt("1", "failed")])).toMatchObject({ exercises: 1, attempts: 2, firstTry: 0 });
  });
});

/** After 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? White mates on f7. Here White misses it with 4. Nc3. */
const MISSED = `[White "Me"]\n[Black "Them"]\n[Result "0-1"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Nc3 Nxh5 0-1`;
const own = async (pgn: string): Promise<Game> => ({ ...(await load(pgn)), playerSide: "w" });

function lines(replies: Record<string, [number, string][]>, depth = 20): ChessEngine {
  return {
    build: "scripted",
    initialize: async () => {},
    newGame() {},
    stop() {},
    dispose() {},
    async analyzePosition(r: SearchRequest) {
      const key = r.searchMoves ? `only ${r.searchMoves[0]}` : r.moves.slice(6).join(" ");
      const list = replies[key] ?? [[0, "a7a6"]];
      return { depth, reachedTarget: true, bestMove: list[0][1], elapsedMs: 1, lines: list.map(([value, uci], i): EngineLine => ({ rank: i + 1, depth, score: { type: "cp", value }, pv: [uci] })) };
    },
  };
}
const candidate = (best: string): Candidate => ({ ply: 7, assessment: { ply: 7, side: "w", label: "blunder", loss: 0.5, confidence: "verified", best: { rank: 1, depth: 16, score: { type: "cp", value: 600 }, pv: [best] }, missedMate: false, allowedMate: false, missedOpportunity: false, phase: "opening" } as Assessment });

describe("exercise generation", () => {
  const make = async (replies: Record<string, [number, string][]>, best = "h5f7", depth = 20) => makePuzzle(lines(replies, depth), memory(), await own(MISSED), candidate(best), signal);
  const bad: [number, string][] = [[-600, "b1c3"]];

  it("accepts one clear answer and equally good answers", async () => {
    const one = (await make({ "": [[600, "h5f7"], [50, "h5e2"]], "only b1c3": bad })) as Puzzle;
    expect(one).toMatchObject({ side: "w", ply: 7, solution: [{ accept: ["h5f7"] }] });
    const two = (await make({ "": [[600, "c4f7"], [595, "h5e5"], [50, "h5e2"]], "only b1c3": bad, c4f7: [[600, "e8e7"]], h5e5: [[595, "c6e5"]] }, "c4f7")) as Puzzle;
    expect(two.solution[0].accept).toEqual(["c4f7", "h5e5"]);
    expect(two.solution).toHaveLength(1);
  });

  it("rejects ambiguous, unstable, shallow and too small differences", async () => {
    expect(await make({ "": [[600, "h5f7"], [500, "h5e2"]], "only b1c3": bad })).toBe("ambiguous");
    expect(await make({ "": [[600, "h5f7"], [600, "h5e5"], [599, "h5e2"], [598, "h5f3"]], "only b1c3": bad })).toBe("ambiguous");
    expect(await make({ "": [[600, "h5e2"], [50, "h5f3"]], "only b1c3": bad })).toBe("unstable");
    expect(await make({ "": [[600, "h5f7"], [50, "h5e2"]], "only b1c3": bad }, "h5f7", 9)).toBe("shallow");
    expect(await make({ "": [[100, "h5f7"], [-60, "h5e2"]], "only b1c3": [[60, "b1c3"]] })).toBe("small");
  });

  it("only uses your own confirmed errors", async () => {
    const game = await own(MISSED);
    const base = candidate("h5f7").assessment;
    const analysis = { assessments: [base, { ...base, ply: 8, side: "b" }, { ...base, ply: 5, confidence: "single" }, { ...base, ply: 3, label: "good" }] } as never;
    expect(candidates(game, analysis).map((c) => c.ply)).toEqual([7]);
    expect(candidates({ ...game, playerSide: undefined }, analysis)).toEqual([]);
  });

  it("checks that the whole solution is legal", async () => {
    const fen = positionsOf((await own(MISSED)).startFen, (await own(MISSED)).moves)[6];
    expect(solutionIsLegal(fen, [{ accept: ["c4f7"], replies: { c4f7: "e8e7" } }, { accept: ["h5e5"], replies: {} }])).toBe(true);
    expect(solutionIsLegal(fen, [{ accept: ["c4f7"], replies: { c4f7: "e8e6" } }])).toBe(false);
    expect(solutionIsLegal(fen, [{ accept: ["c4f7", "h5e5"], replies: { c4f7: "e8e7", h5e5: "c6e5" } }, { accept: ["h5e5"], replies: {} }])).toBe(false);
    expect(solutionIsLegal(fen, [])).toBe(false);
  });
});

describe("with the real engine", () => {
  const engine = nodeEngine();
  afterAll(() => engine.dispose());
  it("turns a missed mate in one into an exercise", { timeout: 60_000 }, async () => {
    const game = await own(MISSED);
    const analysis = await analyzeGame({ engine, cache: memory(), game, profile: PROFILES.quick, signal, inBook: () => false });
    const [first] = candidates(game, analysis);
    expect(first).toMatchObject({ ply: 7, assessment: { missedMate: true } });
    const puzzle = (await makePuzzle(engine, memory(), game, first, signal)) as Puzzle;
    expect(puzzle).toMatchObject({ theme: "mate", solution: [{ accept: ["h5f7"], replies: {} }], playedSan: "Nc3" });
    expect(solutionIsLegal(puzzle.fen, puzzle.solution)).toBe(true);
  });
});
