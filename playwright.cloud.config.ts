import { defineConfig, devices } from "@playwright/test";

const real = process.env.SUPABASE_STACK === "1";

/** Account flows, against the stand-in or a running `supabase start` (SUPABASE_STACK=1). Build first with `npm run build:cloud-test`. */
export default defineConfig({
  testDir: "tests/cloud",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  outputDir: ".artifacts/cloud",
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3200", trace: "retain-on-failure" },
  webServer: [
    ...(real ? [] : [{ command: "node tests/cloud/supabase-stub.ts", url: "http://127.0.0.1:24399/test/link", reuseExistingServer: false }]),
    { command: "npx next start -p 3200", url: "http://localhost:3200/licenses", reuseExistingServer: false, env: { NEXT_DIST_DIR: ".next-cloud", ...(!real && { SUPABASE_SECRET_KEY: "local-test-only" }) } },
  ],
});
