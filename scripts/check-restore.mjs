// Rehearses docs/OPERATIONS.md on the local stack: back up, wipe, restore, then sign in and read a private game.
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("This wipes the database and only runs against a local stack");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const browser = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, options);
const run = (command, args) => execFileSync(command, args, { stdio: "inherit" });
const must = ({ data, error }) => {
  if (error) throw new Error(`${error.code ?? ""} ${error.message}`);
  return data;
};
const password = "local-test-only-1";
const signIn = async (email) => {
  const client = browser();
  return { client, ...(await client.auth.signInWithPassword({ email, password })) };
};

const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, options);
const emails = [`keep-${Date.now()}@example.test`, `other-${Date.now()}@example.test`];
for (const email of emails) must(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
const owner = await signIn(emails[0]);
must(await owner.client.rpc("save_game", { p: { game: { local_id: "pgn:restore", source: "pgn", white: "Ann 'quoted'", black: "Ben\\n", result: "1-0", completion: "finished", pgn: "1. e4 {tab\there} e5 1-0" } } }));
const read = async (client) => must(await client.from("games").select("local_id, white, black, pgn, updated_at"));
const before = JSON.stringify(await read(owner.client));

run("supabase", ["db", "dump", "--data-only", "--use-copy", "--exclude", "private.provider_leases", "--file", "backup.sql"]);
run("supabase", ["db", "reset", "--no-seed"]);
for (let i = 0; ; i++) {
  const health = await fetch(`${url}/auth/v1/health`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } }).catch(() => null);
  if (health?.ok) break;
  if (i > 60) throw new Error("Auth did not come back after the reset");
  await new Promise((r) => setTimeout(r, 1000));
}
if (!(await signIn(emails[0])).error) throw new Error("The reset did not remove the account, so this proves nothing");
run("psql", [process.env.STACK_DB_URL, "-q", "-v", "ON_ERROR_STOP=1", "-c", "set session_replication_role = replica", "-f", "backup.sql"]);

const again = await signIn(emails[0]);
must(again);
if (JSON.stringify(await read(again.client)) !== before) throw new Error("The restored game differs");
const stranger = await signIn(emails[1]);
must(stranger);
if ((await read(stranger.client)).length) throw new Error("Another account can read the restored game");
console.log("Backup and restore work: the password, the game and its access rules survived");
