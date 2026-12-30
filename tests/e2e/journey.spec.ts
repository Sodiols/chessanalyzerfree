import { readFileSync } from "node:fs";
import { buildGame, splitPgn } from "../../src/domain/pgn";
import { ANNOTATED, FOOLS_MATE } from "../fixtures/games";
import { analyze, bar, expect, MISSED, moves, paste, position, test } from "./support";

test("guest imports, analyzes, retries and exports a game @core", async ({ page }) => {
  await paste(page, MISSED);
  await analyze(page);
  await moves(page).getByRole("button", { name: /Nc3/ }).click();
  const insight = page.getByRole("region", { name: "Insight" });
  await expect(insight.getByText("Nc3 lets a forced mate go.")).toBeVisible();
  await expect(insight.getByText("Better move here, instead of Nc3")).toBeVisible();
  await expect(insight.getByRole("heading", { name: "Best next move for Black" })).toBeVisible();

  await insight.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: /You are White/ })).toBeVisible();
  await expect(page.getByText(/Qxf7|Nc3|Solution/)).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await page.getByLabel("Type a move").fill("d3");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText(/d3 is legal, but there is something stronger/)).toBeVisible({ timeout: 25_000 });
  await page.getByLabel("Type a move").fill("Qxf7#");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Solution: 4. Qxf7#")).toBeVisible();
  await page.getByRole("link", { name: "See it in the game" }).click();

  await page.getByRole("link", { name: "Report and export" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Me – Them" })).toBeVisible();
  await page.getByRole("button", { name: "Export" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save file" }).click()]);
  const text = readFileSync(await file.path(), "utf8");
  expect(buildGame(splitPgn(text)[0]).moves).toHaveLength(8);
  expect(text).toContain("%eval");
});

test("the four-move mate: turns, terminal state, flip and reload @core", async ({ page }) => {
  await paste(page, FOOLS_MATE);
  await analyze(page);
  await page.getByRole("button", { name: "Last position" }).click();
  await expect(page.getByRole("heading", { name: "The game is over" })).toBeVisible();
  await expect(page.getByText(/Checkmate, Black wins. There is no next move/)).toBeVisible();
  await expect(bar(page)).toHaveAttribute("data-white", "0");
  await page.getByRole("button", { name: "Previous move" }).click();
  await expect(position(page)).toContainText("Black to move");
  await expect(page.getByRole("button", { name: /Show Qh4# on the board/ })).toBeVisible();
  const before = await bar(page).getAttribute("data-white");
  await page.getByRole("button", { name: "Flip board" }).click();
  await expect(bar(page)).toHaveAttribute("data-white", before!);
  await page.reload();
  await expect(page.getByRole("button", { name: "Analyze again" })).toBeVisible();
  await expect(moves(page).getByRole("button", { name: /g4.*Blunder/ })).toBeVisible();
});

test("keyboard, side lines and the way back", async ({ page }) => {
  await paste(page, ANNOTATED);
  await expect(moves(page)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(moves(page).locator("[aria-current]")).toHaveText(/e5/);
  await page.keyboard.press("End");
  await expect(moves(page).locator("[aria-current]")).toHaveText(/Bd3/);
  await page.keyboard.press("Home");
  await expect(moves(page).locator("[aria-current]")).toHaveCount(0);

  const input = page.getByLabel("Type a move");
  await input.fill("d4");
  await input.press("ArrowLeft");
  await input.press("Enter");
  await expect(page.getByText("You are exploring a side line")).toBeVisible();
  await page.getByRole("button", { name: "Back to the game" }).click();
  await expect(page.getByText("You are exploring a side line")).toHaveCount(0);
  await expect(position(page)).toContainText("White to move");
  await input.fill("e4");
  await input.press("Enter");
  await expect(moves(page).locator("[aria-current]")).toHaveText(/e4/);
  await input.fill("Ke8");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "not a legal move" })).toBeVisible();
});

test("dragging and clicking pieces both play moves", async ({ page }) => {
  await paste(page, FOOLS_MATE);
  const square = (name: string) => page.locator(`[data-square="${name}"]`);
  await square("d2").click();
  await square("d4").click();
  await expect(page.getByText("You are exploring a side line")).toBeVisible();
  await page.keyboard.press("Escape");
  const [from, to] = [(await square("f2").boundingBox())!, (await square("f3").boundingBox())!];
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(moves(page).locator("[aria-current]")).toHaveText(/f3/);
});

test("graph selects a move", async ({ page }) => {
  await paste(page, FOOLS_MATE);
  await analyze(page);
  const graph = page.getByRole("img", { name: /Expected score for White after each move/ });
  const box = (await graph.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(moves(page).locator("[aria-current]")).toHaveText(/e5/);
});

test("training: check a mistake, solve it, and see it scheduled", async ({ page }) => {
  await page.goto("/training");
  await expect(page.getByRole("heading", { name: "Nothing to train yet" })).toBeVisible();
  await paste(page, MISSED);
  await page.getByLabel("Which side were you?").selectOption("w");
  await analyze(page);
  await page.goto("/training");
  await page.getByRole("button", { name: "Check them" }).click();
  await expect(page.getByText(/1 exercise is ready/)).toBeVisible({ timeout: 45_000 });
  await page.getByRole("button", { name: "Start training" }).click();
  await expect(page.getByText(/Solution|Nc3|Qxf7/)).toHaveCount(0);
  await page.getByLabel("Type a move").fill("Qxf7");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Comes back tomorrow.")).toBeVisible();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("heading", { name: "Nothing is due today" })).toBeVisible();
  await expect(page.getByText("Solved on the first try")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText(/Where you lose the most: Forced mates/)).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /Forced mates/ })).toBeVisible();
  await page.goto("/openings");
  await expect(page.getByRole("button", { name: "e4" })).toBeVisible();
});
