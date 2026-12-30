import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "tests/server-only.ts") } },
  oxc: { jsx: { runtime: "automatic" } },
  test: { include: ["tests/{unit,db}/**/*.test.{ts,tsx}"], testTimeout: 30_000 },
});
