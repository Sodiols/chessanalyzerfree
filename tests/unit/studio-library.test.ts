import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { START_FEN } from "@/domain/game";
import { draftOf, EMPTY, place } from "@/features/studio/editor/draft";
import { newTree } from "@/features/studio/gameplay/tree";
import { playReducer, startPlay } from "@/features/studio/gameplay/use-play";
import { cloudLibrary } from "@/features/studio/library/cloud";
import { copyOf, localLibrary, search } from "@/features/studio/library/library";
import { readRecord, type SavedPosition } from "@/features/studio/library/record";
import { ownGames } from "@/features/statistics/stats";
import { openStore, SCHEMA_VERSION } from "@/features/storage/store";
import { load } from "../helpers";
import { FOOLS_MATE } from "../fixtures/games";

const record = (rest: Partial<SavedPosition> = {}): SavedPosition => ({ version: 1, id: "p1", name: "Rook ending", description: "", notes: "", favorite: false, draft: place(EMPTY, "a8", "wP"), createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z", ...rest });
const game = ["e2e4", "e7e5"].reduce((s, uci) => playReducer(s, { type: "play", uci }), startPlay(newTree(START_FEN)));
const played: SavedPosition["played"] = { mode: "computer", tree: game.tree, at: 1, end: null, player: "w", level: 3 };

describe("saved positions", () => {
  it("keeps drafts and games over a restart, in their own table", async () => {
    const store = await openStore("studio");
    await localLibrary(store).save(record());
    await localLibrary(store).save(record({ id: "p2", draft: draftOf(START_FEN), played }));
    store.close();
    const again = await openStore("studio");
    const rows = (await localLibrary(again).list()).map(readRecord);
    expect(rows.map((r) => r?.draft.pieces.a8)).toEqual(["wP", "bR"]);
    expect(rows[1]?.played).toEqual(played);
    expect(await again.all("games")).toEqual([]);
    expect(ownGames(await again.all("games"), await again.all("analyses"), () => null)).toEqual([]);
    await localLibrary(again).remove("p1");
    expect(await again.count("positions")).toBe(1);
  });

  it("upgrades the first version of the database without touching what is in it", async () => {
    const tables = { games: "id", analyses: "gameId", evals: "key", gameIndex: "key", puzzles: "id", attempts: "id", schedules: "puzzleId", players: "id", sync: "id", prefs: "key" };
    const old = await openDB("chess-analysis:veteran", 1, {
      upgrade(db) {
        for (const [name, keyPath] of Object.entries(tables)) {
          const table = db.createObjectStore(name, { keyPath });
          if (name === "evals") table.createIndex("usedAt", "usedAt");
        }
      },
    });
    const saved = await load(FOOLS_MATE);
    await old.put("games", saved);
    await old.put("prefs", { key: "a", value: 1 });
    old.close();
    const store = await openStore("veteran");
    expect(store.persistent).toBe(true);
    expect(SCHEMA_VERSION).toBeGreaterThan(1);
    expect(await store.all("games")).toEqual([saved]);
    expect((await store.get("prefs", "a"))?.value).toBe(1);
    await localLibrary(store).save(record());
    expect(await store.count("positions")).toBe(1);
    await store.trimEvals(1);
  });

  it("does not open damaged records, and refuses to write them", async () => {
    expect(readRecord({ ...record(), version: 2 })).toBeNull();
    expect(readRecord({ ...record(), draft: { ...EMPTY, pieces: { z9: "wK" } } })).toBeNull();
    const broken = { ...played, tree: { ...played!.tree, nodes: [{ ...played!.tree.nodes[0], uci: "e2e5" }, played!.tree.nodes[1]] } };
    expect(readRecord(record({ played: broken as never }))).toBeNull();
    expect(readRecord(record({ played: { ...played!, at: 9 } }))).toBeNull();
    const store = await openStore("strict");
    expect(() => localLibrary(store).save({ ...record(), name: " " })).toThrow();
  });

  it("searches, sorts and copies", () => {
    const list = [record(), record({ id: "p2", name: "Smothered mate", notes: "knight", favorite: true, updatedAt: "2027-02-01T00:00:00.000Z" })];
    expect(search(list, "", false).map((r) => r.id)).toEqual(["p2", "p1"]);
    expect(search(list, "KNIGHT mate", false).map((r) => r.id)).toEqual(["p2"]);
    expect(search(list, "rook", true)).toEqual([]);
    const copy = copyOf(list[1]);
    expect(copy).toMatchObject({ name: "Smothered mate (copy)", favorite: false, notes: "knight" });
    expect(copy.id).not.toBe("p2");
  });

  it("has a cloud version with the same contract", async () => {
    const calls: unknown[] = [];
    const answer = (data: unknown, error: { message: string } | null = null) => Promise.resolve({ data, error });
    let fail = false;
    const client = {
      from: (table: string) => ({
        select: () => ({ order: () => answer([{ record: record() }]) }),
        upsert: (row: unknown, options: unknown) => (calls.push([table, row, options]), answer(null, fail ? { message: "no" } : null)),
        delete: () => ({ eq: (column: string, id: string) => (calls.push([table, column, id]), answer(null)) }),
      }),
    };
    const cloud = cloudLibrary(client as never);
    expect((await cloud.list()).map(readRecord)).toEqual([record()]);
    await cloud.save(record());
    expect(calls[0]).toEqual(["positions", { id: "p1", record: record(), updated_at: record().updatedAt }, { onConflict: "owner,id" }]);
    await cloud.remove("p1");
    expect(calls[1]).toEqual(["positions", "id", "p1"]);
    fail = true;
    await expect(cloud.save(record())).rejects.toThrow("no");
  });
});
