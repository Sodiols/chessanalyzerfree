import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { deleteGame, evalCache, openStore } from "@/features/storage/store";
import { load } from "../helpers";
import { FOOLS_MATE } from "../fixtures/games";

const result = { lines: [], depth: 1, reachedTarget: true, bestMove: null, elapsedMs: 1 };

describe("local storage", () => {
  it("persists across openings and keeps identities apart", async () => {
    const game = await load(FOOLS_MATE);
    const guest = await openStore("guest");
    await guest.put("games", game);
    await guest.put("games", game);
    guest.close();
    expect(await (await openStore("guest")).all("games")).toHaveLength(1);
    expect(await (await openStore("user-a")).all("games")).toHaveLength(0);
  });

  it("evicts the least recently used evaluations", async () => {
    const store = await openStore("lru");
    for (let i = 0; i < 5; i++) await store.put("evals", { key: `k${i}`, value: result, usedAt: i });
    await store.trimEvals(2);
    expect((await store.all("evals")).map((e) => e.key)).toEqual(["k3", "k4"]);
    expect(await evalCache(store).get("k4")).toMatchObject({ depth: 1 });
  });

  it("falls back to memory when the browser blocks storage", async () => {
    const open = vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const store = await openStore("blocked");
    open.mockRestore();
    expect(store.persistent).toBe(false);
    await store.put("prefs", { key: "a", value: 1 });
    expect((await store.get("prefs", "a"))?.value).toBe(1);
  });

  it("deletes a game with everything derived from it", async () => {
    const store = await openStore("del");
    const game = await load(FOOLS_MATE);
    await store.put("games", game);
    await store.put("puzzles", { id: "p", gameId: game.id } as never);
    await store.put("attempts", { id: "t", puzzleId: "p" } as never);
    await store.put("schedules", { puzzleId: "p" } as never);
    await deleteGame(store, game.id);
    for (const table of ["games", "puzzles", "attempts", "schedules"] as const) expect(await store.count(table)).toBe(0);
  });
});
