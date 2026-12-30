import { readdirSync, readFileSync } from "node:fs";
import { PGlite, type Transaction } from "@electric-sql/pglite";

export const A = "00000000-0000-4000-8000-00000000000a";
export const B = "00000000-0000-4000-8000-00000000000b";

/** Real PostgreSQL in WASM with the parts of Supabase that the migrations rely on: roles, auth.users and auth.uid(). */
export async function freshDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  for (const file of readdirSync("supabase/migrations").sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  await db.query("insert into auth.users values ($1, 'a@example.test'), ($2, 'b@example.test')", [A, B]);
  return db;
}

/** Runs as one session, the way PostgREST does: a role plus the verified user ID, inside a transaction. */
export function as<T>(db: PGlite, who: string | "anon" | "service", run: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const user = who !== "anon" && who !== "service" ? who : "";
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await tx.exec(`set local role ${who === "anon" ? "anon" : who === "service" ? "service_role" : "authenticated"}`);
    return run(tx);
  });
}
