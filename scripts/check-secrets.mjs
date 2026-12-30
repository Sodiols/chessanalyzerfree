// Fails when a secret value or a server-only name reaches the browser bundle, or a credential is about to be committed.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const problems = [];
const PATTERNS = [/sb_secret_[A-Za-z0-9_-]{10,}/, /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b(?:ghp|gho|lip)_[A-Za-z0-9]{20,}/];
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\n").filter(Boolean);
for (const file of tracked) {
  if (/(^|\/)\.env/.test(file) && !file.endsWith(".env.example")) problems.push(`${file}: environment files must not be committed`);
  if (/\.(wasm|png|ico|woff2)$/.test(file) || file === "package-lock.json") continue;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue; // Deleted but still listed.
  }
  for (const p of PATTERNS) if (p.test(text)) problems.push(`${file}: looks like a credential (${p.source.slice(0, 20)}…)`);
}

let client = 0;
for (const file of walk(".next/static").filter((f) => /\.(js|css|json)$/.test(f))) {
  client++;
  const text = readFileSync(file, "utf8");
  for (const word of ["SUPABASE_SECRET_KEY", "PROVIDER_CONTACT", "acquire_provider_lease", "mark_player_verified"]) if (text.includes(word)) problems.push(`${file}: contains server-only ${word}`);
  for (const p of PATTERNS) if (p.test(text)) problems.push(`${file}: looks like a credential`);
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`No secrets in ${tracked.length} source files or ${client} browser files`);
