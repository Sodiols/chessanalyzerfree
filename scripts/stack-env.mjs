// Writes the addresses and local development keys of a running `supabase start` where later steps can read them.
// In GitHub Actions that is $GITHUB_ENV. Elsewhere, pass a file name: node scripts/stack-env.mjs .env.stack
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const names = {
  "api.url": "NEXT_PUBLIC_SUPABASE_URL",
  "auth.publishable_key": "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "auth.secret_key": "SUPABASE_SECRET_KEY",
  "db.url": "STACK_DB_URL",
  "mailpit.url": "STACK_MAILPIT_URL",
};
const file = process.env.GITHUB_ENV ?? process.argv[2];
if (!file) throw new Error("Pass a file name to write to");
const output = execFileSync("supabase", ["status", "-o", "env", ...Object.entries(names).flatMap(([k, v]) => ["--override-name", `${k}=${v}`])], { encoding: "utf8" });
const values = Object.fromEntries([...output.matchAll(/^([A-Z0-9_]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]));
const missing = Object.values(names).filter((n) => !values[n]);
if (missing.length) throw new Error(`supabase status did not report ${missing.join(", ")}. It reported: ${Object.keys(values).join(", ")}`);
for (const name of Object.values(names)) {
  if (process.env.GITHUB_ACTIONS && name === "SUPABASE_SECRET_KEY") console.log(`::add-mask::${values[name]}`);
  appendFileSync(file, `${name}=${values[name]}\n`);
}
appendFileSync(file, "SUPABASE_STACK=1\n");
console.log(`Wrote ${Object.values(names).join(", ")}`);
