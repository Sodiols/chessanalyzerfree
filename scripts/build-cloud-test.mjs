// A second build with account features on. It points at the local stand-in, or at `supabase start` when SUPABASE_STACK=1 and
// the two public variables are set. The key below is a placeholder, not a credential.
import { spawnSync } from "node:child_process";

const real = process.env.SUPABASE_STACK === "1";
const result = spawnSync("npx next build", {
  shell: true,
  stdio: "inherit",
  env: { ...process.env, NEXT_DIST_DIR: ".next-cloud", ...(!real && { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:24399", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_test" }), NEXT_PUBLIC_SITE_URL: "http://localhost:3200" },
});
process.exit(result.status ?? 1);
