import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { A, as, B, freshDatabase } from "./harness";

let db: Awaited<ReturnType<typeof freshDatabase>>;
beforeAll(async () => {
  db = await freshDatabase();
  await db.exec(readFileSync("docs/studio-cloud.sql", "utf8"));
});

it("the proposed table for saved positions lets owners reach their own rows and nobody else's", async () => {
  await as(db, A, (tx) => tx.query(`insert into positions (id, record, updated_at) values ('p1', '{"name":"Mine"}', now())`));
  const own = (who: string) => as(db, who, (tx) => tx.query("select record->>'name' as name from positions"));
  expect((await own(A)).rows).toEqual([{ name: "Mine" }]);
  expect((await own(B)).rows).toEqual([]);
  await expect(own("anon")).rejects.toThrow(/permission denied/);
  await as(db, B, (tx) => tx.query("delete from positions"));
  expect((await own(A)).rows).toHaveLength(1);
  await expect(as(db, B, (tx) => tx.query("insert into positions (owner, id, record) values ($1, 'x', '{}')", [A]))).rejects.toThrow(/permission denied/);
  await expect(as(db, A, (tx) => tx.query("insert into positions (id, record) select 'n' || i, '{}' from generate_series(1, 500) i"))).rejects.toThrow(/storage_quota_reached/);
});
