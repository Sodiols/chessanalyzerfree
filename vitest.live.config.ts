import path from "node:path";
import { defineConfig } from "vitest/config";

/** Opt-in checks against the real providers: `npm run test:live`. Never part of CI. */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "tests/server-only.ts") } },
  test: { include: ["tests/live/**/*.test.ts"], testTimeout: 40_000, fileParallelism: false, sequence: { concurrent: false } },
});
