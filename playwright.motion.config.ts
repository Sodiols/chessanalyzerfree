import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);
/** Records the move badges frame by frame into .artifacts/motion. Needs a build and ffmpeg. Run with `npm run motion:record`. */
export default defineConfig({
  testDir: "tests/motion",
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  reporter: "list",
  outputDir: ".artifacts/motion-run",
  use: { baseURL: process.env.MOTION_URL ?? `http://localhost:${port}` },
  ...(!process.env.MOTION_URL && { webServer: { command: `npx next start -p ${port}`, url: `http://localhost:${port}/licenses`, reuseExistingServer: true } }),
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 768 } } },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } },
  ],
});
