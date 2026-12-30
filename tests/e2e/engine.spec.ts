import { readFileSync } from "node:fs";
import engine from "../../src/config/engine.json" with { type: "json" };
import { FOOLS_MATE } from "../fixtures/games";
import { analyze, expect, moves, paste, test } from "./support";

const LONG = readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8");

test("engine loads on demand with the right types, caching and policy @core", async ({ page, request }) => {
  const loaded: string[] = [];
  page.on("request", (r) => r.url().includes("/engine/") && loaded.push(r.url()));
  await paste(page, FOOLS_MATE);
  await expect(moves(page)).toBeVisible();
  expect(loaded).toEqual([]);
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
  await paste(page, LONG);
  await page.getByRole("button", { name: "Analyze game" }).click();
  await expect(page.getByText(/Position ([2-9]\d|\d{3}) of 126/)).toBeVisible({ timeout: 40_000 });
  // The board answers while the engine works.
  const started = Date.now();
  await page.keyboard.press("ArrowRight");
  await expect(moves(page).locator("[aria-current]")).toHaveText(/d4/);
  expect(Date.now() - started).toBeLessThan(1500);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/This analysis was stopped after \d+ of 126 positions/)).toBeVisible({ timeout: 5000 });
  await page.reload();
  await page.getByRole("button", { name: "Continue" }).click();
  // Finished positions come from the cache, so progress passes the old point at once.
  await expect(page.getByText(/Position ([2-9]\d|\d{3}) of 126/)).toBeVisible({ timeout: 8000 });
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("switching games stops the old analysis", async ({ page }) => {
  await paste(page, LONG);
  await page.getByRole("button", { name: "Analyze game" }).click();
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
  await page.getByRole("button", { name: "Analyze game" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "could not be downloaded" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Analyze game" })).toBeEnabled();
  await expect(moves(page)).toBeVisible();
});
