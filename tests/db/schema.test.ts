import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { compact, expand, packGame, unpackGame, compactSchema } from "@/features/accounts/compact";
import { newShareToken } from "@/features/accounts/cloud";
import type { GameAnalysis } from "@/features/analysis/analyze-game";
import { analyzeGame } from "@/features/analysis/analyze-game";
import { STANDARD } from "@/features/analysis/profiles";
import { positionsOf } from "@/domain/game";
import { load, memory } from "../helpers";
import { FOOLS_MATE } from "../fixtures/games";
import { A, as, B, freshDatabase } from "./harness";

let db: PGlite;
const TABLES = ["games", "analyses", "puzzles", "attempts", "schedules", "players", "shares"];
const count = async (who: string, table: string) => Number((await as(db, who, (tx) => tx.query<{ n: number }>(`select count(*)::int as n from public.${table}`))).rows[0].n);

const payload = (localId = "pgn:one", extra = {}) => ({
  game: { local_id: localId, source: "pgn", external_id: null, url: null, white: "Ann", black: "Ben", result: "0-1", played_at: "2025-03-02", player_side: "w", completion: "finished", pgn: FOOLS_MATE },
  analysis: { profile: "quick", engine_build: "x", eval_version: "e1", status: "complete", positions: [null], key_lines: [] },
  puzzles: [{ id: `${localId}:3`, gameId: localId, ply: 3 }],
  attempts: [{ id: `t-${localId}`, puzzleId: `${localId}:3`, at: "2025-03-03T10:00:00Z", outcome: "first-try", hints: 0, tries: 1 }],
  schedules: [{ puzzleId: `${localId}:3`, stage: 1, due: "2025-03-04", lastAttemptId: `t-${localId}`, lastAt: "2025-03-03T10:00:00Z" }],
  ...extra,
});
const save = (who: string, p: object) => as(db, who, async (tx) => (await tx.query<{ id: string }>("select public.save_game($1) as id", [p])).rows[0].id);

beforeAll(async () => {
  db = await freshDatabase();
  await save(A, payload());
  await as(db, A, (tx) => tx.query("insert into public.players (provider, username) values ('lichess', 'Ann_A')"));
  const game = await save(A, payload());
  await as(db, A, (tx) => tx.query("insert into public.shares (game_id, token_digest, snapshot) values ($1, $2, '{}')", [game, "0".repeat(64)]));
});

describe("row level security", () => {
  it("shows each table to its owner and nobody else", async () => {
    for (const table of TABLES) {
      expect(await count(A, table), `${table} for owner`).toBe(1);
      expect(await count(B, table), `${table} for another user`).toBe(0);
      await expect(count("anon", table), `${table} for anonymous`).rejects.toThrow(/permission denied/);
    }
  });

  it("covers every public table", async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>("select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid = relnamespace where nspname = 'public' and relkind = 'r'");
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it("stops another user from changing or deleting rows", async () => {
    const changed = await as(db, B, async (tx) => [
      (await tx.query("update public.games set white = 'x' returning id")).rows.length,
      (await tx.query("delete from public.games returning id")).rows.length,
      (await tx.query("update public.shares set revoked_at = now() returning id")).rows.length,
    ]);
    expect(changed).toEqual([0, 0, 0]);
  });

  it("does not let anyone choose the owner, claim verification or move rows", async () => {
    const attempt = (who: string, sql: string, args: unknown[] = []) => as(db, who, (tx) => tx.query(sql, args));
    await expect(attempt(B, "insert into public.games (owner, local_id, source, white, black, result, completion, pgn) values ($1, 'pgn:x', 'pgn', 'a', 'b', '*', 'study', 'x')", [A])).rejects.toThrow(/permission denied/);
    await expect(attempt(A, "update public.games set owner = $1", [B])).rejects.toThrow(/permission denied/);
    await expect(attempt(A, "update public.analyses set provenance = 'verified'")).rejects.toThrow(/permission denied/);
    await expect(attempt(A, "update public.players set verified_at = now()")).rejects.toThrow(/permission denied/);
    await expect(attempt(A, "insert into public.players (provider, username, verified_at) values ('lichess', 'zz', now())")).rejects.toThrow(/permission denied/);
  });

  it("rejects children attached to someone else's game", async () => {
    const game = await save(A, payload());
    await expect(as(db, B, (tx) => tx.query("insert into public.puzzles (id, game_id, data) values ('p', $1, '{}')", [game]))).rejects.toThrow(/foreign key/);
    await expect(as(db, B, (tx) => tx.query("insert into public.shares (game_id, token_digest, snapshot) values ($1, $2, '{}')", [game, "1".repeat(64)]))).rejects.toThrow(/foreign key/);
  });
});

describe("saving", () => {
  it("is idempotent and keeps users' copies of the same game apart", async () => {
    const first = await save(A, payload("lichess:abc"));
    expect(await save(A, payload("lichess:abc"))).toBe(first);
    expect(await save(B, payload("lichess:abc"))).not.toBe(first);
    const { rows } = await as(db, A, (tx) => tx.query("select count(*)::int as games, (select count(*)::int from public.attempts) as attempts from public.games"));
    expect(rows[0]).toEqual({ games: 2, attempts: 2 });
  });

  it("never moves a schedule backwards", async () => {
    const at = (stage: number, lastAt: string) => payload("pgn:sched", { schedules: [{ puzzleId: "pgn:sched:3", stage, due: "2025-05-01", lastAttemptId: "t", lastAt }] });
    await save(A, at(3, "2025-04-10T00:00:00Z"));
    await save(A, at(1, "2025-04-01T00:00:00Z"));
    const { rows } = await as(db, A, (tx) => tx.query<{ stage: number }>("select stage from public.schedules where puzzle_id = 'pgn:sched:3'"));
    expect(rows[0].stage).toBe(3);
  });

  it("rolls back completely when one part is invalid", async () => {
    await expect(save(A, payload("pgn:bad", { attempts: [{ id: "z", puzzleId: "missing", at: "2025-01-01", outcome: "failed", hints: 0, tries: 1 }] }))).rejects.toThrow();
    expect((await as(db, A, (tx) => tx.query("select 1 from public.games where local_id = 'pgn:bad'"))).rows).toHaveLength(0);
  });

  it("enforces the per-account limit but still updates existing games", async () => {
    const C = randomUUID();
    await db.query("insert into auth.users values ($1, 'c@example.test')", [C]);
    await db.query("insert into public.games (owner, local_id, source, white, black, result, completion, pgn) select $1, 'pgn:' || i, 'pgn', 'a', 'b', '*', 'study', 'x' from generate_series(1, 1000) i", [C]);
    await expect(save(C, payload("pgn:new"))).rejects.toThrow(/game_quota_reached/);
    await expect(save(C, payload("pgn:1"))).resolves.toBeTruthy();
    await as(db, C, (tx) => tx.query("select public.delete_own_account()"));
    expect((await db.query("select 1 from public.games where owner = $1", [C])).rows).toHaveLength(0);
  });

  it("limits the total size, shares, attempts and usernames of one account", async () => {
    const F = randomUUID();
    await db.query("insert into auth.users values ($1, 'f@example.test')", [F]);
    // Random text hardly compresses, so 200 games of 180,000 characters are far over 25 MB.
    const fill = (n: number, from: number) => as(db, F, (tx) => tx.query("insert into public.games (local_id, source, white, black, result, completion, pgn) select 'pgn:' || i, 'pgn', 'a', 'b', '*', 'study', (select string_agg(gen_random_uuid()::text, '') from generate_series(1, 5000) where i > 0) from generate_series($1::int, $2::int) i", [from, from + n - 1]));
    await fill(100, 1);
    await expect(fill(100, 1000)).rejects.toThrow(/storage_quota_reached/);
    expect((await as(db, F, (tx) => tx.query("select 1 from public.games"))).rows).toHaveLength(100);

    const game = await save(F, payload("pgn:1"));
    await expect(as(db, F, (tx) => tx.query("insert into public.shares (game_id, token_digest, snapshot) select $1, encode(sha256(i::text::bytea), 'hex'), '{}' from generate_series(1, 201) i", [game]))).rejects.toThrow(/storage_quota_reached/);
    await expect(as(db, F, (tx) => tx.query("insert into public.players (provider, username) select 'lichess', 'user' || i from generate_series(1, 21) i"))).rejects.toThrow(/storage_quota_reached/);
    await expect(as(db, F, (tx) => tx.query("insert into public.attempts (id, puzzle_id, at, outcome, hints, tries) select i::text, 'pgn:1:3', now(), 'failed', 0, 1 from generate_series(1, 20001) i"))).rejects.toThrow(/storage_quota_reached/);
    // Other accounts are not affected, and the limits cannot be called or switched off by a client.
    await expect(save(B, payload("pgn:other"))).resolves.toBeTruthy();
    await expect(as(db, F, (tx) => tx.query("alter table public.games disable trigger account_limits"))).rejects.toThrow(/must be owner/);
    await as(db, F, (tx) => tx.query("select public.delete_own_account()"));
  });

  it("needs a signed-in user", async () => {
    await expect(save("anon", payload())).rejects.toThrow(/permission denied/);
  });
});

describe("sharing", () => {
  const open = async (token: string, who = "anon") => (await as(db, who, (tx) => tx.query<{ r: { white: string } | null }>("select public.get_shared_report($1) as r", [token]))).rows[0].r;
  const share = async (expires: string | null = null) => {
    const { token, digest } = await newShareToken();
    expect(digest).toBe(createHash("sha256").update(token).digest("hex"));
    const game = await save(A, payload("pgn:shared"));
    await as(db, A, (tx) => tx.query("insert into public.shares (game_id, token_digest, snapshot, expires_at) values ($1, $2, $3, $4)", [game, digest, { white: "White" }, expires]));
    return { token, digest };
  };

  it("opens exactly one snapshot with the right token", async () => {
    const { token, digest } = await share();
    expect(await open(token)).toEqual({ white: "White" });
    expect(await open(token, B)).toEqual({ white: "White" });
    expect(await open(digest)).toBeNull();
    expect(await open("x".repeat(43))).toBeNull();
    expect(await open("")).toBeNull();
  });

  it("stops at expiry, revocation and deletion", async () => {
    expect(await open((await share(new Date(Date.now() - 1000).toISOString())).token)).toBeNull();
    expect(await open((await share(new Date(Date.now() + 60_000).toISOString())).token)).not.toBeNull();
    const revoked = await share();
    await as(db, A, (tx) => tx.query("update public.shares set revoked_at = now() where token_digest = $1", [revoked.digest]));
    expect(await open(revoked.token)).toBeNull();
    const deleted = await share();
    await as(db, A, (tx) => tx.query("delete from public.games where local_id = 'pgn:shared'"));
    expect(await open(deleted.token)).toBeNull();
  });
});

describe("provider throttle", () => {
  const call = async (sql: string, args: unknown[], who = "service") => (await as(db, who, (tx) => tx.query<{ r: never }>(`select ${sql} as r`, args))).rows[0].r as never;
  it("is closed to browsers", async () => {
    await expect(call("public.block_provider($1, $2)", ["lichess", 60], "anon")).rejects.toThrow(/permission denied/);
    await expect(call("public.acquire_provider_lease($1, $2, $3)", ["lichess", randomUUID(), 5], A)).rejects.toThrow(/permission denied/);
    await expect(call("public.mark_player_verified($1, $2)", [A, "x"], A)).rejects.toThrow(/permission denied/);
  });
  it("gives one holder the lease until it is released or expires", async () => {
    const [one, two] = [randomUUID(), randomUUID()];
    const acquire = (holder: string, seconds = 20) => call("public.acquire_provider_lease($1, $2, $3)", ["chesscom", holder, seconds]) as Promise<{ granted: boolean }>;
    expect((await acquire(one)).granted).toBe(true);
    expect((await acquire(two)).granted).toBe(false);
    await call("public.release_provider_lease($1, $2)", ["chesscom", two]);
    expect((await acquire(two)).granted).toBe(false);
    await call("public.release_provider_lease($1, $2)", ["chesscom", one]);
    expect((await acquire(two, 1)).granted).toBe(true);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await acquire(one)).granted).toBe(true);
  });
  it("blocks for at least a minute and counts visitors", async () => {
    await call("public.block_provider($1, $2)", ["lichess", 5]);
    const lease = (await call("public.acquire_provider_lease($1, $2, $3)", ["lichess", randomUUID(), 5])) as { granted: boolean; retry_after: number };
    expect(lease.granted).toBe(false);
    expect(lease.retry_after).toBeGreaterThan(55);
    const hit = () => call("public.consume_rate_limit($1, $2, $3)", ["bucket", 2, 3600]);
    expect([await hit(), await hit(), await hit()]).toEqual([true, true, false]);
  });
  it("records a verified name for its owner", async () => {
    await call("public.mark_player_verified($1, $2)", [A, "ann_a"]);
    const { rows } = await as(db, A, (tx) => tx.query<{ username: string; ok: boolean }>("select username, verified_at is not null as ok from public.players"));
    expect(rows).toEqual([{ username: "ann_a", ok: true }]);
  });
  it("keeps the same name on two sites apart, and takes no other site", async () => {
    await call("public.mark_player_verified($1, $2, $3)", [A, "ann_a", "chesscom"]);
    const { rows } = await as(db, A, (tx) => tx.query<{ provider: string }>("select provider from public.players where verified_at is not null order by provider"));
    expect(rows).toEqual([{ provider: "chesscom" }, { provider: "lichess" }]);
    await expect(call("public.mark_player_verified($1, $2, $3)", [A, "ann_a", "elsewhere"])).rejects.toThrow(/check constraint/);
    await expect(call("public.mark_player_verified($1, $2, $3)", [A, "x", "chesscom"], A)).rejects.toThrow(/permission denied/);
    await as(db, A, (tx) => tx.query("delete from public.players where provider = 'chesscom'"));
  });
});

describe("account deletion", () => {
  it("removes everything the user owned and nothing else", async () => {
    await save(B, payload("pgn:keep"));
    await as(db, A, (tx) => tx.query("select public.delete_own_account()"));
    for (const table of TABLES) expect((await db.query(`select 1 from public.${table} where owner = $1`, [A])).rows).toHaveLength(0);
    expect(await count(B, "games")).toBeGreaterThan(0);
    await db.query("insert into auth.users values ($1, 'a@example.test')", [A]);
  });
});

describe("cloud format", () => {
  it("rebuilds the same game and labels, and measures storage", async () => {
    const game = await load(readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8"));
    const fens = positionsOf(game.startFen, game.moves);
    let n = 0;
    const engine = {
      build: "scripted",
      initialize: async () => {},
      newGame() {},
      stop() {},
      dispose() {},
      analyzePosition: async (r: { depth: number; moves: string[]; searchMoves?: string[] }) => {
        const uci = r.searchMoves?.[0] ?? (n++ % 3 ? game.moves[r.moves.length]?.uci : "a2a3") ?? "a2a3";
        return { lines: [{ rank: 1, depth: r.depth, score: { type: "cp" as const, value: ((r.moves.length * 37) % 400) - 200 }, pv: [uci, "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4", "g8f6"] }], depth: r.depth, reachedTarget: true, bestMove: uci, elapsedMs: 1 };
      },
    };
    const analysis: GameAnalysis = await analyzeGame({ engine, cache: memory(), game, profile: STANDARD, signal: new AbortController().signal, inBook: () => false });
    const packed = compactSchema.parse(JSON.parse(JSON.stringify(compact(analysis))));
    const restored = expand(game, packed, () => false);
    expect(restored.assessments.map((a) => [a.label, a.loss])).toEqual(analysis.assessments.map((a) => [a.label, a.loss]));
    expect(fens).toHaveLength(126);

    const D = randomUUID();
    await db.query("insert into auth.users values ($1, 'd@example.test')", [D]);
    const size = async () => Number((await db.query<{ s: number }>("select sum(pg_total_relation_size(c.oid))::int as s from pg_class c join pg_namespace n on n.oid = relnamespace where nspname = 'public' and relkind = 'r'")).rows[0].s);
    const before = await size();
    for (let i = 0; i < 60; i++) await save(D, { game: { ...packGame(game), local_id: `lichess:size${i}` }, analysis: packed });
    const perGame = Math.round((await size() - before) / 60);
    console.log(`storage per saved ${game.moves.length}-ply game with analysis and indexes: ${perGame} bytes`);
    expect(perGame).toBeLessThan(25_000);

    const { rows } = await as(db, D, (tx) => tx.query<Record<string, unknown>>("select id, local_id, source, external_id, url, player_side, completion, played_at::text, rated, pgn, updated_at::text from public.games where local_id = 'lichess:size0'"));
    const back = await unpackGame(rows[0] as never);
    expect(back.moves).toEqual(game.moves);
  });
});
