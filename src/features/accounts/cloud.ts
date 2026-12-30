import type { SupabaseClient } from "@supabase/supabase-js";
import { positionsOf } from "@/domain/game";
import { loadBook } from "@/features/openings/book";
import type { Snapshot } from "@/features/reports/snapshot";
import { snapshotSchema } from "@/features/reports/snapshot";
import type { LocalStore } from "@/features/storage/store";
import type { Attempt, Puzzle, Schedule } from "@/features/training/types";
import { cloudGameSchema, compact, compactSchema, expand, packGame, unpackGame } from "./compact";

const PAGE = 25;

export class CloudError extends Error {}

function explain(error: { message?: string; code?: string; details?: string } | null): CloudError {
  const message = error?.message ?? "";
  if (message.includes("game_quota_reached")) return new CloudError("Your account holds the maximum of 1,000 saved games. Delete some to save more.");
  if (message.includes("storage_quota_reached")) return new CloudError("Your account has reached its storage limit. Remove some saved games or shared links to save more.");
  if (error?.code === "42501" || /jwt|not_signed_in/i.test(message)) return new CloudError("Your session has ended. Sign in again. Your work is still on this device.");
  if (error?.code === "23514" || error?.code === "22P02") return new CloudError("This game is too large or not valid for cloud storage. It stays on this device.");
  return new CloudError("The cloud could not be reached. Your work is still on this device and marked as not saved.");
}

/** Saves one game with everything derived from it. Repeating it after an interruption is safe. */
export async function pushGame(client: SupabaseClient, store: LocalStore, gameId: string): Promise<void> {
  const game = await store.get("games", gameId);
  if (!game) return;
  const startedAt = new Date().toISOString();
  const previous = await store.get("sync", gameId);
  await store.put("sync", { ...previous, id: gameId, state: "pending", error: undefined, updatedAt: previous?.updatedAt ?? startedAt });
  const fail = async (error: CloudError) => {
    await store.put("sync", { id: gameId, cloudId: previous?.cloudId, state: "failed", error: error.message, updatedAt: startedAt });
    throw error;
  };
  const [analysis, puzzles, attempts, schedules] = await Promise.all([store.get("analyses", gameId), store.all("puzzles"), store.all("attempts"), store.all("schedules")]);
  const own = puzzles.filter((p) => p.gameId === gameId);
  const ids = new Set(own.map((p) => p.id));
  const payload = {
    game: packGame(game),
    analysis: analysis ? compact(analysis) : null,
    puzzles: own,
    attempts: attempts.filter((a) => ids.has(a.puzzleId)),
    schedules: schedules.filter((s) => ids.has(s.puzzleId)),
  };
  let result;
  try {
    result = await client.rpc("save_game", { p: payload });
  } catch {
    return fail(explain(null));
  }
  if (result.error) return fail(explain(result.error));
  await store.put("sync", { id: gameId, cloudId: result.data as string, state: "saved", updatedAt: startedAt });
}

/** Games that have never been saved, failed to save, or changed since they were saved. */
export async function pendingGames(store: LocalStore): Promise<string[]> {
  const [games, analyses, sync, puzzles, schedules] = await Promise.all([store.all("games"), store.all("analyses"), store.all("sync"), store.all("puzzles"), store.all("schedules")]);
  const state = new Map(sync.map((s) => [s.id, s]));
  const changed = new Map(analyses.map((a) => [a.gameId, a.updatedAt]));
  const gameOf = new Map(puzzles.map((p) => [p.id, p.gameId]));
  for (const [id, at] of [...puzzles.map((p) => [p.gameId, p.createdAt]), ...schedules.map((s) => [gameOf.get(s.puzzleId), s.lastAt])]) if (id && at && at > (changed.get(id) ?? "")) changed.set(id, at);
  return games.filter((g) => state.get(g.id)?.state !== "saved" || (changed.get(g.id) ?? "") > state.get(g.id)!.updatedAt).map((g) => g.id);
}

export type CloudListing = { id: string; localId: string; white: string; black: string; result: string; playedAt: string | null };

export async function listCloudGames(client: SupabaseClient, page: number): Promise<{ rows: CloudListing[]; total: number; pageSize: number }> {
  const { data, count, error } = await client
    .from("games")
    .select("id, local_id, white, black, result, played_at", { count: "exact" })
    .order("played_at", { ascending: false, nullsFirst: false })
    .order("id")
    .range(page * PAGE, page * PAGE + PAGE - 1);
  if (error) throw explain(error);
  return { rows: data.map((r) => ({ id: r.id, localId: r.local_id, white: r.white, black: r.black, result: r.result, playedAt: r.played_at })), total: count ?? 0, pageSize: PAGE };
}

/** Brings one saved game to this device. Newer local work is kept. */
export async function pullGame(client: SupabaseClient, store: LocalStore, cloudId: string): Promise<string> {
  const { data, error } = await client
    .from("games")
    .select("id, local_id, source, external_id, url, player_side, completion, played_at, rated, pgn, updated_at, analyses(profile, engine_build, eval_version, status, positions, key_lines, updated_at), puzzles(data, attempts(id, puzzle_id, at, outcome, hints, tries), schedules(puzzle_id, stage, due, last_attempt_id, last_at))")
    .eq("id", cloudId)
    .single();
  if (error) throw explain(error);
  const game = await unpackGame(cloudGameSchema.parse(data));
  const local = await store.get("games", game.id);
  await store.put("games", local ? { ...game, playerSide: local.playerSide ?? game.playerSide, importedAt: local.importedAt } : game);

  const remote = compactSchema.safeParse([data.analyses].flat()[0]);
  const mine = await store.get("analyses", game.id);
  if (remote.success && (!mine || Date.parse(remote.data.updated_at ?? "") > Date.parse(mine.updatedAt))) await store.put("analyses", expand(game, remote.data, (await loadBook()).has));

  for (const row of data.puzzles as unknown as { data: Puzzle; attempts: Record<string, never>[]; schedules: Record<string, never>[] | Record<string, never> }[]) {
    await store.put("puzzles", row.data);
    for (const a of row.attempts) await store.put("attempts", { id: a.id, puzzleId: a.puzzle_id, at: a.at, outcome: a.outcome, hints: a.hints, tries: a.tries } as Attempt);
    for (const s of [row.schedules].flat()) {
      if (!s) continue;
      const existing = await store.get("schedules", s.puzzle_id);
      if (!existing || Date.parse(existing.lastAt) < Date.parse(s.last_at)) await store.put("schedules", { puzzleId: s.puzzle_id, stage: s.stage, due: s.due, lastAttemptId: s.last_attempt_id, lastAt: s.last_at } as Schedule);
    }
  }
  await store.put("sync", { id: game.id, cloudId, state: "saved", updatedAt: new Date().toISOString() });
  return game.id;
}

export async function deleteCloudGame(client: SupabaseClient, store: LocalStore, cloudId: string, localId: string): Promise<void> {
  const { error } = await client.from("games").delete().eq("id", cloudId);
  if (error) throw explain(error);
  await store.remove("sync", localId);
}

/** Copies chosen guest games into the account's database on this device. Guest data stays where it was. */
export async function copyGames(from: LocalStore, to: LocalStore, ids: string[]): Promise<void> {
  const [puzzles, attempts, schedules] = await Promise.all([from.all("puzzles"), from.all("attempts"), from.all("schedules")]);
  for (const id of ids) {
    const [game, analysis] = [await from.get("games", id), await from.get("analyses", id)];
    if (!game) continue;
    // Never replace what the account already has.
    if (!(await to.get("games", id))) await to.put("games", game);
    if (analysis && !(await to.get("analyses", id))) await to.put("analyses", analysis);
    for (const p of puzzles.filter((x) => x.gameId === id)) {
      if (await to.get("puzzles", p.id)) continue;
      await to.put("puzzles", p);
      for (const a of attempts.filter((x) => x.puzzleId === p.id)) await to.put("attempts", a);
      const s = schedules.find((x) => x.puzzleId === p.id);
      if (s) await to.put("schedules", s);
    }
  }
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/** 256 random bits as base64url. Only its digest is stored, so a database reader cannot open the report. */
export async function newShareToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));
  return { token, digest };
}

export async function createShare(client: SupabaseClient, cloudId: string, snapshot: Snapshot, expiresAt: string | null): Promise<string> {
  const { token, digest } = await newShareToken();
  const { error } = await client.from("shares").insert({ game_id: cloudId, token_digest: digest, snapshot: snapshotSchema.parse(snapshot), expires_at: expiresAt });
  if (error) throw explain(error);
  return token;
}

export type ShareRow = { id: string; created_at: string; expires_at: string | null; revoked_at: string | null; games: { white: string; black: string } | null };

export async function listShares(client: SupabaseClient): Promise<ShareRow[]> {
  const { data, error } = await client.from("shares").select("id, created_at, expires_at, revoked_at, games(white, black)").order("created_at", { ascending: false }).limit(100);
  if (error) throw explain(error);
  return data as unknown as ShareRow[];
}

export async function revokeShare(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client.from("shares").update({ revoked_at: new Date().toISOString() }).eq("id", id);
  if (error) throw explain(error);
}

/** Null when the link is wrong, expired or revoked. The page does not say which. */
export async function openShare(client: SupabaseClient, token: string): Promise<Snapshot | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const { data, error } = await client.rpc("get_shared_report", { p_token: token });
  if (error) throw explain(error);
  const parsed = snapshotSchema.safeParse(data);
  if (!parsed.success) return null;
  try {
    positionsOf(parsed.data.startFen, parsed.data.moves);
    return parsed.data;
  } catch {
    return null;
  }
}
