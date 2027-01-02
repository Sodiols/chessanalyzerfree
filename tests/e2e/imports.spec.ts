import { readFileSync } from "node:fs";
import { ANNOTATED, CUSTOM_BLACK, FOOLS_MATE } from "../fixtures/games";
import { expect, moves, paste, position, test } from "./support";

const LICHESS = readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8");
const lichessGame = { provider: "lichess", externalId: "q7ZvsdUF", url: "https://lichess.org/q7ZvsdUF", pgn: LICHESS, white: { name: "Lance5500", rating: 2389 }, black: { name: "TryingHard87", rating: 2498 }, result: "1/2-1/2" };
const chessCom = JSON.parse(readFileSync("tests/fixtures/chesscom-archive.json", "utf8")).games[0];
const chessComGame = { provider: "chesscom", externalId: "live/700000001", url: chessCom.url, pgn: chessCom.pgn, white: { name: "fixture_ann" }, black: { name: "fixture_ben" }, result: "0-1", finalBoard: chessCom.fen.split(" ")[0] };

test("a Lichess link opens at its orientation and move @core", async ({ page }) => {
  await page.route("**/api/import/lichess/game?id=q7ZvsdUF", (r) => r.fulfill({ json: { game: lichessGame } }));
  await paste(page, "https://lichess.org/q7ZvsdUF/black#23");
  await expect(moves(page).locator("[aria-current]")).toHaveText(/12?|Nf3/);
  await expect(page.locator("[data-square]").first()).toHaveAttribute("data-square", "h1");
  // The engine starts with the game. WebKit reports an error when a page is left while it is still loading.
  const running = page.getByText(/^Position \d+ of \d+/);
  await expect(running).toBeVisible({ timeout: 30_000 });
  // Saved now, so the same link no longer needs the network.
  await page.unroute("**/api/import/lichess/game?id=q7ZvsdUF");
  await page.route("**/api/import/**", (r) => r.abort());
  await paste(page, "lichess.org/q7ZvsdUF");
  await expect(moves(page)).toBeVisible();
  await expect(running).toBeVisible({ timeout: 30_000 });
});

test("a Chess.com link asks for the player and month, then matches exactly", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/api/import/chesscom/archives?*", (r) => r.fulfill({ json: { months: ["2025-03", "2025-02"] } }));
  await page.route("**/api/import/chesscom/games?*", (r) => {
    asked.push(new URL(r.request().url()).search);
    return asked.length === 1 ? r.fulfill({ status: 404, json: { error: { code: "not_found", message: "That game is not in fixture_ann's archive for 2025-03." } } }) : r.fulfill({ json: { game: chessComGame } });
  });
  await paste(page, "https://www.chess.com/game/live/700000001");
  await page.getByLabel("Either player").fill("Fixture_Ann");
  await page.getByRole("button", { name: "Show months" }).click();
  await page.getByRole("button", { name: "Find game" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "is not in" })).toBeVisible();
  await page.getByRole("button", { name: "Find game" }).click();
  await expect(moves(page).getByRole("button")).toHaveCount(4);
  expect(asked[1]).toContain("game=live%2F700000001");
});

test("player search lists games and opens one", async ({ page }) => {
  await page.route("**/api/import/lichess/games?*", (r) => r.fulfill({ json: { games: [lichessGame, { ...lichessGame, externalId: "aaaaaaaa", unsupported: "Atomic" }] } }));
  await page.goto("/analyzer");
  await page.getByRole("tab", { name: "Find by player" }).click();
  await page.getByLabel("Public username").fill("Lance5500");
  await page.getByRole("button", { name: "Show games" }).click();
  await expect(page.getByRole("button", { name: /Atomic is not supported/ })).toBeDisabled();
  await page.getByRole("list", { name: "Games" }).getByRole("button").first().click();
  await expect(moves(page)).toBeVisible();
});

test("a failed import keeps the open game", async ({ page }) => {
  await page.route("**/api/import/**", (r) => r.fulfill({ status: 429, json: { error: { code: "rate_limited", message: "Lichess is limiting requests right now. Try again in 60 seconds, or paste the PGN.", retryAfter: 60 } } }));
  await paste(page, FOOLS_MATE);
  await page.getByRole("button", { name: "Open another game" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Game link or PGN").fill("https://lichess.org/bbbbbbbb");
  await dialog.getByRole("button", { name: "Open game" }).click();
  await expect(dialog.getByRole("alert")).toContainText("60 seconds");
  await dialog.getByLabel("Game link or PGN").fill("https://lichess.org/training");
  await dialog.getByRole("button", { name: "Open game" }).click();
  await expect(dialog.getByRole("alert")).toContainText("does not point to a game");
  await page.keyboard.press("Escape");
  await expect(moves(page).getByRole("button")).toHaveCount(4);
});

test("files: several games, a broken one, drag and drop, and illegal moves", async ({ page }) => {
  await page.goto("/analyzer");
  const file = { name: "games.pgn", mimeType: "application/x-chess-pgn", buffer: Buffer.from(`${ANNOTATED}\n\n${FOOLS_MATE}\n\n[White "Broken"]\n\n1. e4 e4 *`) };
  await page.getByLabel("PGN file").setInputFiles(file);
  await expect(page.getByText("This PGN has 3 games.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Broken/ })).toBeDisabled();
  await page.getByRole("button", { name: /Ann – Ben/ }).click();
  await expect(moves(page).getByRole("button")).toHaveCount(4);

  await page.goto("/analyzer");
  const data = await page.evaluateHandle((pgn) => {
    const d = new DataTransfer();
    d.items.add(new File([pgn], "one.pgn"));
    return d;
  }, ANNOTATED);
  await page.getByLabel("Game link or PGN").dispatchEvent("drop", { dataTransfer: data });
  await expect(moves(page).getByRole("button")).toHaveCount(33);
  await paste(page, "1. e4 e5 2. Ke3 *");
  await expect(page.getByRole("alert").filter({ hasText: "2. Ke3 is not a legal move here" })).toBeVisible();
});

test("a game without a result needs an answer first, and offline is explained", async ({ page, context }) => {
  await paste(page, CUSTOM_BLACK);
  await expect(page.getByRole("heading", { name: "Is this game finished?" })).toBeVisible();
  await page.getByRole("button", { name: "It is a study position" }).click();
  await expect(position(page)).toContainText("Black to move");
  await expect(moves(page)).toContainText("57");
  await page.goto("/analyzer");
  await context.setOffline(true);
  await page.getByLabel("Game link or PGN").fill("https://lichess.org/cccccccc");
  await page.getByRole("button", { name: "Open game" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You are offline" })).toBeVisible();
  await context.setOffline(false);
});

test("PGN text is never treated as markup", async ({ page }) => {
  await paste(page, `[White "<img src=x onerror=alert(1)>"]\n[Result "1-0"]\n\n1. e4 {<script>alert(1)</script>} e5 1-0`);
  await expect(moves(page)).toContainText("<script>alert(1)</script>");
  await expect(page.locator("img[src=x]")).toHaveCount(0);
});
