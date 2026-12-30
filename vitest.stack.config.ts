import path from "node:path";
import { defineConfig } from "vitest/config";

/** Needs a running `supabase start` and the variables written by scripts/stack-env.mjs. */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "tests/server-only.ts") } },
  test: { include: ["tests/stack/**/*.test.ts"], testTimeout: 30_000, hookTimeout: 60_000 },
});
