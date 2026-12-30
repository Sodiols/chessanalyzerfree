// A second build with account features on, pointed at the local stand-in. The key below is a placeholder, not a credential.
import { spawnSync } from "node:child_process";
const result = spawnSync("npx next build", {
  shell: true,
  stdio: "inherit",
  env: { ...process.env, NEXT_DIST_DIR: ".next-cloud", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54399", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_test", NEXT_PUBLIC_SITE_URL: "http://localhost:3200" },
});
process.exit(result.status ?? 1);
