import { readFileSync } from "node:fs";
import engine from "../../src/config/engine.json" with { type: "json" };
import { FOOLS_MATE } from "../fixtures/games";
import { openFixture } from "./seed";
import { analyze, expect, moves, paste, test } from "./support";

const LONG = readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8");

test("engine loads on demand with the right types, caching and policy @core", async ({ page, request }) => {
  const loaded: string[] = [];
  page.on("request", (r) => r.url().includes("/engine/") && loaded.push(r.url()));
  await page.goto("/analyzer");
  await page.waitForLoadState("networkidle");
  expect(loaded, "nothing is downloaded before a game is opened").toEqual([]);
  await paste(page, FOOLS_MATE);
  await analyze(page);
  const js = await request.get(`${engine.directory}/${engine.js}`);
  const wasm = await request.get(`${engine.directory}/${engine.wasm}`);
  expect(js.headers()["content-type"]).toMatch(/javascript/);
  expect(wasm.headers()["content-type"]).toBe("application/wasm");
  for (const r of [js, wasm]) {
    expect(r.headers()["cache-control"]).toContain("immutable");
    expect(r.headers()["content-security-policy"]).toContain("default-src 'none'");
  }
  expect((await request.get(`${engine.directory}/LICENSE-GPL-3.0.txt`)).ok()).toBe(true);
  expect(await (await request.get(`${engine.directory}/SOURCE.txt`)).text()).toContain(engine.source);
});

test("cancel, continue from the checkpoint, and stay responsive @core", async ({ page }) => {
  test.slow();
  await paste(page, LONG);
  await expect(page.getByText(/Position ([2-9]\d|\d{3}) of 126/)).toBeVisible({ timeout: 120_000 });
  // The board answers while the engine works.
  const started = Date.now();
  await page.keyboard.press("ArrowRight");
  await expect(moves(page).locator("[aria-current]")).toHaveText(/d4/);
  expect(Date.now() - started).toBeLessThan(1500);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/This analysis was stopped after \d+ of 126 positions/)).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page.reload();
  // Finished positions come from the cache, so progress passes the old point at once.
  await expect(page.getByText(/Position ([2-9]\d|\d{3}) of 126/)).toBeVisible({ timeout: 8000 });
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("switching games stops the old analysis", async ({ page }) => {
  await paste(page, LONG);
  await expect(page.getByText(/Position \d+ of 126/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Open another game" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Game link or PGN").fill(FOOLS_MATE);
  await dialog.getByRole("button", { name: "Open game" }).click();
  await expect(moves(page).getByRole("button")).toHaveCount(4);
  await expect(page.getByText(/of 126/)).toHaveCount(0);
  await analyze(page);
  await page.getByRole("button", { name: "Last position" }).click();
  await expect(page.getByText(/Checkmate, Black wins/)).toBeVisible();
});

test("explains when the engine cannot start, and keeps the game", async ({ page }) => {
  await page.route("**/*.wasm", (r) => r.abort());
  await paste(page, FOOLS_MATE);
  await expect(page.getByRole("alert").filter({ hasText: "could not be downloaded" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeEnabled();
  await expect(moves(page)).toBeVisible();
});

test("the analysis runs once by itself, and choosing a side does not restart it", async ({ page }) => {
  await paste(page, LONG);
  await expect(page.getByText(/Position ([5-9]|\d{2,}) of 126/)).toBeVisible({ timeout: 40_000 });
  await page.getByLabel("Which side were you?").selectOption("w");
  await expect(page.getByText(/Position [1-4] of 126/)).toHaveCount(0);
  await expect(page.getByText(/Position \d{2,} of 126/)).toBeVisible({ timeout: 40_000 });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByText(/of 126,|Starting the engine/)).toHaveCount(0);
});

test("a game saved with the old quick analysis keeps its badges while it is analyzed again", async ({ page }) => {
  await openFixture(page, "labels", "&ply=7", "quick");
  await expect(page.getByText("Analyzing the game")).toBeVisible();
  await expect(page.locator("[data-badge=brilliant]")).toBeVisible();
  await analyze(page);
  await page.reload();
  await expect(page.getByText(/^Analysis complete/)).toBeVisible();
  await expect(page.getByText("Analyzing the game")).toHaveCount(0);
});

test("the first analysis stands in front, and leads to the board by button or by itself", async ({ page }) => {
  await page.removeLocatorHandler(page.getByRole("button", { name: "Quick analyze" }));
  const front = page.getByRole("dialog", { name: "Analyzing the game" });
  await paste(page, LONG);
  await expect(front).toBeVisible();
  await expect(front.getByRole("progressbar")).toBeVisible();
  await front.getByRole("button", { name: "Quick analyze" }).click();
  await expect(front).toHaveCount(0);
  // The best move is there long before the badges, and the analysis goes on beside the board.
  await expect(page.getByRole("button", { name: /^1\. .*Show .* on the board/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Analyzing the game")).toBeVisible();
  await expect(page.getByText(/of 126/)).toBeVisible();

  await paste(page, FOOLS_MATE);
  await expect(front).toBeVisible();
  await expect(front).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByText(/^Analysis complete/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^Analysis complete/)).toBeVisible();
  await expect(front).toHaveCount(0);
});
