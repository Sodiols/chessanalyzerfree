// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { START_FEN, type Side } from "@/domain/game";
import { EngineAborted, EngineFailure, type ChessEngine, type SearchRequest, type SearchResult } from "@/features/analysis/engine/types";
import { useComputer } from "@/features/studio/engine/use-computer";
import { lineGame, newTree } from "@/features/studio/gameplay/tree";
import { usePlay } from "@/features/studio/gameplay/use-play";

type Ask = SearchRequest & { answer: (uci: string) => void; fail: (e: Error) => void };
/** Answers only when the test says so, like a slow engine. */
function slowEngine() {
  const asked: Ask[] = [];
  const engine = {
    analyzePosition: (r: SearchRequest) =>
      new Promise<SearchResult>((resolve, reject) => {
        asked.push({ ...r, answer: (uci) => resolve({ lines: [], depth: 1, reachedTarget: true, bestMove: uci, elapsedMs: 1 }), fail: reject });
        r.signal?.addEventListener("abort", () => reject(new EngineAborted()));
      }),
  } as unknown as ChessEngine;
  return { asked, getEngine: vi.fn(async () => engine) };
}
const setup = (side: Side | null = "b", fen = START_FEN) => {
  const { asked, getEngine } = slowEngine();
  const view = renderHook(
    ({ side, level }) => {
      const play = usePlay(newTree(fen));
      return { play, computer: useComputer({ play, side, level, getEngine }) };
    },
    { initialProps: { side, level: 1 } },
  );
  const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(600)));
  const moves = () => lineGame(view.result.current.play.tree, view.result.current.play.tip).moves.map((m) => m.uci);
  return { ...view, asked, getEngine, settle, moves, move: (uci: string) => act(async () => view.result.current.play.dispatch({ type: "play", uci, main: true })) };
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => (cleanup(), vi.useRealTimers()));

describe("the computer", () => {
  it("does not start the engine before its turn, and answers once", async () => {
    const t = setup();
    await t.settle();
    expect(t.getEngine).not.toHaveBeenCalled();
    await t.move("e2e4");
    expect(t.result.current.computer.thinking).toBe(true);
    expect(t.asked[0]).toMatchObject({ startFen: START_FEN, moves: ["e2e4"], skill: 0, depth: 1 });
    t.asked[0].answer("e7e5");
    t.asked[0].answer("e7e5");
    await t.settle();
    expect(t.moves()).toEqual(["e2e4", "e7e5"]);
    expect(t.asked).toHaveLength(1);
    expect(t.result.current.computer.thinking).toBe(false);
  });

  it("makes the first move when the position asks for it", async () => {
    const t = setup("b", "4k3/8/8/8/8/8/4P3/4K3 b - - 0 7");
    await t.settle();
    t.asked[0].answer("e8e7");
    await t.settle();
    expect(t.moves()).toEqual(["e8e7"]);
  });

  it("drops its search when a move is taken back, the game restarts, or the sides change", async () => {
    const t = setup();
    await t.move("e2e4");
    await act(async () => t.result.current.play.dispatch({ type: "undo", until: "w" }));
    expect(t.asked[0].signal?.aborted).toBe(true);
    t.asked[0].answer("e7e5");
    await t.settle();
    expect(t.moves()).toEqual([]);

    await t.move("d2d4");
    await act(async () => t.result.current.play.dispatch({ type: "restart" }));
    expect(t.asked[1].signal?.aborted).toBe(true);
    await t.move("c2c4");
    t.rerender({ side: "w", level: 1 });
    expect(t.asked[2].signal?.aborted).toBe(true);
    await t.settle();
    expect(t.moves()).toEqual(["c2c4"]);
    t.rerender({ side: "b", level: 5 });
    await t.settle();
    expect(t.asked[3]).toMatchObject({ moves: ["c2c4"], skill: 14 });
    t.unmount();
    expect(t.asked[3].signal?.aborted).toBe(true);
  });

  it("never plays an illegal move, and answers even while an earlier move is on the board", async () => {
    const t = setup();
    await t.move("e2e4");
    await act(async () => t.result.current.play.dispatch({ type: "edge", end: false }));
    t.asked[0].answer("e7e4");
    await t.settle();
    expect(t.moves()).toEqual(["e2e4"]);
    await act(async () => t.result.current.computer.retry());
    await t.settle();
    t.asked.at(-1)!.answer("e7e5");
    await t.settle();
    expect(t.moves()).toEqual(["e2e4", "e7e5"]);
    expect(t.result.current.play.at).toBe(t.result.current.play.tip);
  });

  it("tries a crashed engine again once, then says so and waits", async () => {
    const t = setup();
    await t.move("e2e4");
    t.asked[0].fail(new EngineFailure("It stopped."));
    await t.settle();
    expect(t.asked).toHaveLength(2);
    t.asked[1].fail(new EngineFailure("It stopped."));
    await t.settle();
    expect(t.result.current.computer).toMatchObject({ error: "It stopped.", thinking: false });
    await act(async () => t.result.current.computer.retry());
    await t.settle();
    t.asked[2].answer("c7c5");
    await t.settle();
    expect(t.moves()).toEqual(["e2e4", "c7c5"]);
  });

  it("stays quiet when the game is over", async () => {
    const t = setup("b", "7k/8/5QK1/8/8/8/8/8 w - - 0 1");
    await t.move("f6g7");
    await t.settle();
    expect(t.getEngine).not.toHaveBeenCalled();
  });
});
