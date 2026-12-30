import { pgDump } from "@electric-sql/pglite-tools/pg_dump";
import { expect, it } from "vitest";
import { newShareToken } from "@/features/accounts/cloud";
import { FOOLS_MATE } from "../fixtures/games";
import { A, as, B, freshDatabase } from "./harness";

/** The procedure in docs/OPERATIONS.md: migrations first, then a data-only pg_dump, with triggers off while loading. */
it("a data dump restores into a fresh database with policies intact", async () => {
  const source = await freshDatabase();
  const { token, digest } = await newShareToken();
  await as(source, A, async (tx) => {
    const game = { local_id: "pgn:a", source: "pgn", white: "Ann 'quoted'", black: "Ben\\n", result: "0-1", played_at: null, player_side: "w", completion: "finished", pgn: FOOLS_MATE };
    const analysis = { profile: "quick", engine_build: "x", eval_version: "e1", status: "complete", positions: [[12, 1, "c", 30, "e2e4"]], key_lines: [] };
    const { rows } = await tx.query<{ id: string }>("select public.save_game($1) as id", [{ game, analysis, puzzles: [{ id: "p" }], attempts: [], schedules: [] }]);
    await tx.query("insert into public.shares (game_id, token_digest, snapshot) values ($1, $2, '{\"ok\": true}')", [rows[0].id, digest]);
  });
  const dump = await (await pgDump({ pg: source, args: ["--data-only", "--schema=public", "--no-owner", "--no-privileges"] })).text();

  const target = await freshDatabase();
  await target.exec("set session_replication_role = replica");
  await target.exec(dump);
  // The dump changes settings for its own session only. Real clients connect in new sessions.
  await target.exec("reset all");

  const read = async (db: typeof source) => (await db.query("select g.*, a.positions from public.games g join public.analyses a on a.game_id = g.id")).rows;
  expect(await read(target)).toEqual(await read(source));
  expect((await as(target, B, (tx) => tx.query("select * from public.games"))).rows).toHaveLength(0);
  expect((await as(target, "anon", (tx) => tx.query<{ r: unknown }>("select public.get_shared_report($1) r", [token]))).rows[0].r).toEqual({ ok: true });
  await as(target, A, (tx) => tx.query("select public.delete_own_account()"));
  expect((await target.query("select * from public.puzzles")).rows).toHaveLength(0);
});
