import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Game } from "@/domain/game";
import { createShare, deleteCloudGame, listCloudGames, listShares, openShare, pendingGames, pullGame, pushGame, revokeShare } from "@/features/accounts/cloud";
import { linkPlayer, mergePlayers, unlinkPlayer } from "@/features/accounts/players";
import { analyzeGame } from "@/features/analysis/analyze-game";
import { saveGame } from "@/features/imports/save";
import { loadBook } from "@/features/openings/book";
import { makeSnapshot, SHARE_DEFAULT } from "@/features/reports/snapshot";
import { MemoryStore } from "@/features/storage/store";
import type { Attempt, Puzzle } from "@/features/training/types";
import { ANNOTATED, FOOLS_MATE } from "../fixtures/games";
import { FAST, load, memory, scripted } from "../helpers";

/** The app's own sync, sharing and throttle code against the real Auth service, PostgREST and PostgreSQL from `supabase start`. */
const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Run scripts/stack-env.mjs first.`);
  return value;
};
const URL_ = env("NEXT_PUBLIC_SUPABASE_URL");
const PUBLISHABLE = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const SECRET = env("SUPABASE_SECRET_KEY");
if (!["127.0.0.1", "localhost"].includes(new URL(URL_).hostname)) throw new Error("These tests create and delete accounts and only run against a local stack.");

const TABLES = ["games", "analyses", "puzzles", "attempts", "schedules", "players", "shares"];
const PASSWORD = "local-test-only-1";
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const client = (extra = {}) => createClient(URL_, PUBLISHABLE, { ...options, ...extra });
const admin = createClient(URL_, SECRET, options);
const run = crypto.randomUUID().slice(0, 8);

type Person = { id: string; email: string; client: SupabaseClient };
async function person(name: string, extra = {}): Promise<Person> {
  const email = `${name}-${run}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  const c = client(extra);
  const signedIn = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  return { id: data.user.id, email, client: c };
}

let ann: Person;
let ben: Person;
const anon = client();
const store = new MemoryStore("user-ann");
let game: Game;
let cloudId: string;

beforeAll(async () => {
  [ann, ben] = [await person("ann"), await person("ben")];
  game = await saveGame(store, { ...(await load(ANNOTATED)), playerSide: "b", rated: false });
  const engine = scripted((r) => (r.moves.length >= 32 ? 900 : 20));
  const analysis = await analyzeGame({ engine, cache: memory(), game, profile: FAST, signal: new AbortController().signal, inBook: (await loadBook()).has });
  await store.put("analyses", analysis);
  await store.put("puzzles", { id: "position|p1", gameId: game.id, ply: 32, theme: "defence", createdAt: "2026-01-01T00:00:00.000Z", solution: [{ accept: ["f7f6"], replies: {} }] } as unknown as Puzzle);
  await store.put("attempts", { id: "attempt-1", puzzleId: "position|p1", at: "2026-01-02T10:00:00.000Z", outcome: "first-try", hints: 0, tries: 1 } as Attempt);
  await store.put("schedules", { puzzleId: "position|p1", stage: 2, due: "2026-01-09", lastAttemptId: "attempt-1", lastAt: "2026-01-02T10:00:00.000Z" });
  await pushGame(ann.client, store, game.id);
  cloudId = (await store.get("sync", game.id))!.cloudId!;
});

describe("saving and synchronizing", () => {
  it("brings the same game, analysis and training to a second device", async () => {
    const second = new MemoryStore("user-ann");
    expect(await pullGame(ann.client, second, cloudId)).toBe(game.id);
    const [a, b] = [await store.get("games", game.id), await second.get("games", game.id)];
    expect({ ...b, importedAt: "" }).toEqual({ ...a, importedAt: "" });
    const [before, after] = [await store.get("analyses", game.id), await second.get("analyses", game.id)];
    expect(after!.assessments.map((x) => [x.ply, x.label, x.loss])).toEqual(before!.assessments.map((x) => [x.ply, x.label, x.loss]));
    expect(await second.all("puzzles")).toEqual(await store.all("puzzles"));
    expect(await second.all("attempts")).toMatchObject([{ id: "attempt-1", puzzleId: "position|p1", outcome: "first-try" }]);
    expect(await second.all("schedules")).toMatchObject([{ puzzleId: "position|p1", stage: 2, due: "2026-01-09" }]);
    expect(await pendingGames(second)).toEqual([]);
  });

  it("saves once when the answer to the first attempt is lost", async () => {
    let lose = true;
    const flaky = await person("flaky", {
      global: {
        fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
          const response = await fetch(input, init);
          if (lose && String(input).includes("save_game")) {
            lose = false;
            throw new TypeError("connection lost");
          }
          return response;
        },
      },
    });
    const own = new MemoryStore("user-flaky");
    const g = await saveGame(own, await load(FOOLS_MATE));
    await expect(pushGame(flaky.client, own, g.id)).rejects.toThrow(/still on this device/);
    expect(await pendingGames(own)).toEqual([g.id]);
    await pushGame(flaky.client, own, g.id);
    expect(await pendingGames(own)).toEqual([]);
    expect((await listCloudGames(flaky.client, 0)).total).toBe(1);
  });

  it("does not let an older device move a schedule back", async () => {
    const old = new MemoryStore("user-ann");
    await pullGame(ann.client, old, cloudId);
    await old.put("schedules", { puzzleId: "position|p1", stage: 0, due: "2026-01-02", lastAttemptId: "x", lastAt: "2026-01-01T00:00:00.000Z" });
    await pushGame(ann.client, old, game.id);
    const { data } = await ann.client.from("schedules").select("stage");
    expect(data).toEqual([{ stage: 2 }]);
  });
});

describe("isolation", () => {
  it("gives anonymous visitors no table and no save function", async () => {
    for (const table of TABLES) expect((await anon.from(table).select("*")).error?.code, table).toBe("42501");
    expect((await anon.rpc("save_game", { p: {} })).error?.code).toBe("42501");
    expect((await anon.rpc("delete_own_account")).error?.code).toBe("42501");
  });

  it("hides one account's rows from another", async () => {
    for (const table of TABLES) expect((await ben.client.from(table).select("*")).data, table).toEqual([]);
    await expect(pullGame(ben.client, new MemoryStore("user-ben"), cloudId)).rejects.toThrow();
    expect((await ben.client.from("games").update({ white: "x" }).eq("id", cloudId).select()).data).toEqual([]);
    expect((await ben.client.from("games").delete().eq("id", cloudId).select()).data).toEqual([]);
    expect((await listCloudGames(ann.client, 0)).total).toBe(1);
  });

  it("refuses foreign owners, foreign games and protected columns", async () => {
    const row = { local_id: "pgn:x", source: "pgn", white: "a", black: "b", result: "*", completion: "study", pgn: "x" };
    expect((await ben.client.from("games").insert({ ...row, owner: ann.id })).error?.code).toBe("42501");
    expect((await ben.client.from("shares").insert({ game_id: cloudId, token_digest: "0".repeat(64), snapshot: {} })).error?.code).toBe("23503");
    expect((await ann.client.from("analyses").update({ provenance: "verified" }).eq("game_id", cloudId)).error?.code).toBe("42501");
    expect((await ann.client.from("players").insert({ provider: "lichess", username: "zz", verified_at: "2026-01-01" })).error?.code).toBe("42501");
  });

  it("rejects a session token that was changed", async () => {
    const token = (await ann.client.auth.getSession()).data.session!.access_token;
    const [head, , signature] = token.split(".");
    const claims = Buffer.from(JSON.stringify({ sub: ben.id, role: "authenticated", exp: 4_000_000_000 })).toString("base64url");
    const status = async (jwt: string) => (await fetch(`${URL_}/rest/v1/games?select=id`, { headers: { apikey: PUBLISHABLE, authorization: `Bearer ${jwt}` } })).status;
    expect(await status(token)).toBe(200);
    expect(await status(`${head}.${claims}.${signature}`)).toBe(401);
  });

  it("keeps a session through refresh", async () => {
    const { data, error } = await ben.client.auth.refreshSession();
    expect(error).toBeNull();
    expect(data.user?.id).toBe(ben.id);
  });
});

describe("sharing", () => {
  const snapshot = async () => makeSnapshot(game, (await store.get("analyses", game.id))!, null, SHARE_DEFAULT);

  it("opens for anyone with the link until it is turned off", async () => {
    const token = await createShare(ann.client, cloudId, await snapshot(), null);
    expect(await openShare(anon, token)).toEqual(await snapshot());
    expect(await openShare(ben.client, token)).not.toBeNull();
    expect(await openShare(anon, "A".repeat(43))).toBeNull();
    const [share] = await listShares(ann.client);
    expect(share.games).toEqual({ white: game.white.name, black: game.black.name });
    expect(await listShares(ben.client)).toEqual([]);
    await revokeShare(ben.client, share.id);
    expect(await openShare(anon, token)).not.toBeNull();
    await revokeShare(ann.client, share.id);
    expect(await openShare(anon, token)).toBeNull();
  });

  it("stops at its end date and when the game is removed", async () => {
    const soon = await createShare(ann.client, cloudId, await snapshot(), new Date(Date.now() + 2500).toISOString());
    expect(await openShare(anon, soon)).not.toBeNull();
    await new Promise((r) => setTimeout(r, 3000));
    expect(await openShare(anon, soon)).toBeNull();

    const other = await saveGame(store, await load(FOOLS_MATE));
    await pushGame(ann.client, store, other.id);
    const id = (await store.get("sync", other.id))!.cloudId!;
    const token = await createShare(ann.client, id, await snapshot(), null);
    await deleteCloudGame(ann.client, store, id, other.id);
    expect(await openShare(anon, token)).toBeNull();
    expect(await store.get("games", other.id)).toBeTruthy();
  });
});

describe("usernames and limits", () => {
  it("merges usernames across devices and removes them exactly", async () => {
    const [one, two] = [new MemoryStore("user-ben"), new MemoryStore("user-ben")];
    await linkPlayer(one, "lichess", "Ben_10");
    await mergePlayers(ben.client, one);
    await mergePlayers(ben.client, one);
    const { error } = await admin.rpc("mark_player_verified", { p_owner: ben.id, p_username: "BEN_10" });
    expect(error).toBeNull();
    // The same call the Chess.com check makes, with the provider named.
    expect((await admin.rpc("mark_player_verified", { p_owner: ben.id, p_username: "ben_10", p_provider: "chesscom" })).error).toBeNull();
    expect((await ben.client.rpc("mark_player_verified", { p_owner: ben.id, p_username: "other", p_provider: "chesscom" })).error?.code).toBe("42501");
    expect((await ben.client.from("players").select("verified_at").eq("provider", "chesscom").single()).data?.verified_at).toBeTruthy();
    await ben.client.from("players").delete().eq("provider", "chesscom");
    await linkPlayer(one, "lichess", "BenX10");
    await mergePlayers(ben.client, one);
    await mergePlayers(ben.client, two);
    expect((await two.all("players")).map((p) => [p.username, p.verified]).sort()).toEqual([["BEN_10", true], ["BenX10", false]]);
    await unlinkPlayer(two, (await two.get("players", "lichess:ben_10"))!, ben.client);
    expect((await ben.client.from("players").select("username")).data).toEqual([{ username: "BenX10" }]);
  });

  it("reports account limits through the API", async () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({ provider: "chesscom", username: `limit${i}` }));
    expect((await ben.client.from("players").insert(rows)).error?.message).toContain("storage_quota_reached");
  });

  it("lets only the server use the throttle, and shares one lease between instances", async () => {
    for (const c of [anon, ben.client]) expect((await c.rpc("acquire_provider_lease", { p_provider: "lichess", p_holder: crypto.randomUUID(), p_seconds: 5 })).error?.code).toBe("42501");
    const { withProvider, limitVisitor } = await import("@/features/imports/server/gate");
    const elsewhere = () => admin.rpc("acquire_provider_lease", { p_provider: "lichess", p_holder: crypto.randomUUID(), p_seconds: 1 });
    await withProvider("lichess", async () => expect((await elsewhere()).data).toMatchObject({ granted: false }));
    expect((await elsewhere()).data).toMatchObject({ granted: true });
    await expect(limitVisitor(new Request("http://localhost", { headers: { "x-real-ip": "203.0.113.7" } }))).resolves.toBeUndefined();
  });
});

describe("account deletion", () => {
  it("removes the login and every row, and leaves others alone", async () => {
    expect((await ann.client.rpc("delete_own_account")).error).toBeNull();
    expect((await client().auth.signInWithPassword({ email: ann.email, password: PASSWORD })).error?.status).toBe(400);
    expect((await admin.auth.admin.getUserById(ann.id)).error?.status).toBe(404);
    expect((await admin.auth.admin.getUserById(ben.id)).data.user?.id).toBe(ben.id);
    expect((await ben.client.from("players").select("username")).data).toHaveLength(1);
  });
});
