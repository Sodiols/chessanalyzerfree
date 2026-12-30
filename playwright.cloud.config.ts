import { defineConfig, devices } from "@playwright/test";

/** Account flows. Build first with `npm run build:cloud-test`. */
export default defineConfig({
  testDir: "tests/cloud",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [["list"]],
  outputDir: ".artifacts/cloud",
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3200", trace: "retain-on-failure" },
  webServer: [
    { command: "node tests/cloud/supabase-stub.ts", url: "http://127.0.0.1:54399/test/link", reuseExistingServer: false },
    { command: "npx next start -p 3200", url: "http://localhost:3200/licenses", reuseExistingServer: false, env: { NEXT_DIST_DIR: ".next-cloud" } },
  ],
});
