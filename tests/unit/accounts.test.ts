import { beforeEach, describe, expect, it, vi } from "vitest";
import { copyGames, openShare, pendingGames, pushGame } from "@/features/accounts/cloud";
import { linkPlayer, syncPlayer } from "@/features/accounts/players";
import { safePath } from "@/features/accounts/safe-redirect";
import { importApi } from "@/features/imports/client";
import { saveGame } from "@/features/imports/save";
import { MemoryStore } from "@/features/storage/store";
import { FOOLS_MATE, REPETITION } from "../fixtures/games";
import { load } from "../helpers";

const client = (rpc: (name: string, args: object) => Promise<{ data?: unknown; error: unknown }>) => ({ rpc: vi.fn(rpc) }) as never;

describe("redirects", () => {
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/%0d%0a/x y", "javascript:alert(1)", "", null])("falls back for %j", (v) => {
    expect(safePath(v)).toBe("/dashboard");
  });
  it("keeps paths inside the app", () => {
    expect(safePath("/reports/view?game=lichess%3Aabc#x")).toBe("/reports/view?game=lichess%3Aabc#x");
  });
});

describe("cloud sync", () => {
  let store: MemoryStore;
  beforeEach(() => {
    store = new MemoryStore("user-a");
  });

  it("keeps work locally and marks it when saving fails, then succeeds on retry", async () => {
    const game = await saveGame(store, await load(FOOLS_MATE));
    expect(await pendingGames(store)).toEqual([game.id]);
    await expect(pushGame(client(async () => Promise.reject(new TypeError("offline"))), store, game.id)).rejects.toThrow(/still on this device/);
    expect(await store.get("sync", game.id)).toMatchObject({ state: "failed" });
    expect(await store.get("games", game.id)).toBeTruthy();
    expect(await pendingGames(store)).toEqual([game.id]);
    await pushGame(client(async () => ({ data: "11111111-1111-4111-8111-111111111111", error: null })), store, game.id);
    expect(await store.get("sync", game.id)).toMatchObject({ state: "saved", cloudId: "11111111-1111-4111-8111-111111111111" });
    expect(await pendingGames(store)).toEqual([]);
  });

  it("explains a full account and an ended session", async () => {
    const game = await saveGame(store, await load(FOOLS_MATE));
    await expect(pushGame(client(async () => ({ error: { message: "game_quota_reached" } })), store, game.id)).rejects.toThrow(/1,000/);
    await expect(pushGame(client(async () => ({ error: { message: "storage_quota_reached" } })), store, game.id)).rejects.toThrow(/storage limit/);
    await expect(pushGame(client(async () => ({ error: { message: "x", code: "42501" } })), store, game.id)).rejects.toThrow(/Sign in again/);
  });

  it("notices a new analysis after saving", async () => {
    const game = await saveGame(store, await load(FOOLS_MATE));
    await pushGame(client(async () => ({ data: "x", error: null })), store, game.id);
    await store.put("analyses", { gameId: game.id, updatedAt: new Date(Date.now() + 1000).toISOString() } as never);
    expect(await pendingGames(store)).toEqual([game.id]);
  });

  it("copies only chosen guest games and never replaces account data", async () => {
    const guest = new MemoryStore("guest");
    const [a, b] = [await saveGame(guest, await load(FOOLS_MATE)), await saveGame(guest, await load(REPETITION))];
    await store.put("games", { ...a, playerSide: "b" });
    await copyGames(guest, store, [a.id]);
    expect((await store.get("games", a.id))!.playerSide).toBe("b");
    expect(await store.get("games", b.id)).toBeUndefined();
    expect(await guest.count("games")).toBe(2);
  });

  it("does not ask the server about malformed share tokens and rejects broken snapshots", async () => {
    const c = client(async () => ({ data: { version: 1 }, error: null }));
    expect(await openShare(c, "short")).toBeNull();
    expect((c as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).not.toHaveBeenCalled();
    expect(await openShare(c, "a".repeat(43))).toBeNull();
  });
});

describe("linked usernames", () => {
  it("recognizes your side without overriding your choice", async () => {
    const store = new MemoryStore("guest");
    const game = { ...(await load(FOOLS_MATE)), source: "lichess" as const, id: "lichess:aaaaaaaa", externalId: "aaaaaaaa" };
    await store.put("games", game);
    await store.put("games", { ...game, id: "lichess:bbbbbbbb", playerSide: "w" });
    await linkPlayer(store, "lichess", "BEN");
    expect((await store.get("games", "lichess:aaaaaaaa"))!.playerSide).toBe("b");
    expect((await store.get("games", "lichess:bbbbbbbb"))!.playerSide).toBe("w");
  });

  it("imports only new games, counts what it skips, and asks for less next time", async () => {
    const store = new MemoryStore("guest");
    const player = await linkPlayer(store, "lichess", "Ben");
    const row = (id: string, extra = {}) => ({ provider: "lichess" as const, externalId: id, url: `https://lichess.org/${id}`, pgn: FOOLS_MATE, white: { name: "Ann" }, black: { name: "Ben" }, result: "0-1" as const, ...extra });
    const list = vi.spyOn(importApi, "lichessGames").mockResolvedValue({ games: [row("aaaaaaaa"), row("cccccccc", { unsupported: "Atomic" })] });
    expect(await syncPlayer(store, player, () => {})).toEqual({ added: 1, skipped: 1 });
    expect(list.mock.calls[0][1]).toEqual({});
    expect(await syncPlayer(store, (await store.get("players", player.id))!, () => {})).toEqual({ added: 0, skipped: 1 });
    expect(list.mock.calls[1][1]!.since).toBeGreaterThan(0);
    expect((await store.get("games", "lichess:aaaaaaaa"))!.playerSide).toBe("b");
    list.mockRestore();
  });
});
