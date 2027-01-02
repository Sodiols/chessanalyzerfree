import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { buildGame, splitPgn } from "../../src/domain/pgn";
import { listen, take } from "./listen";
import { expect, MISSED, moves, paste, test } from "./support";

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const square = (page: Page, name: string) => page.locator(`#main [data-square="${name}"]`);
const piece = (page: Page, name: string) => square(page, name).locator("[data-piece]");
const spare = (page: Page, code: string) => page.locator(`[data-spare="${code}"] [data-piece]`);
const fen = (page: Page) => page.getByLabel("Position as FEN");
const ready = (page: Page) => page.getByRole("region", { name: "Is it ready?" });
const engineStarted = (page: Page) => page.evaluate(() => performance.getEntriesByType("resource").some((r) => r.name.includes("stockfish")));

async function open(page: Page, position?: string) {
  await page.goto(`/studio${position ? `?fen=${encodeURIComponent(position)}` : ""}`);
  await square(page, "e4").waitFor();
  if (position) await expect(fen(page)).toHaveValue(position);
}
async function put(page: Page, placed: Record<string, string>) {
  for (const [name, code] of Object.entries(placed)) {
    if ((await page.locator(`[data-spare="${code}"] [role=button]`).getAttribute("aria-pressed")) !== "true") await spare(page, code).click();
    await square(page, name).click();
  }
  await page.keyboard.press("Escape");
}
async function drag(page: Page, from: ReturnType<typeof square>, to: { x: number; y: number } | ReturnType<typeof square>) {
  const center = async (l: ReturnType<typeof square>) => {
    const b = (await l.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const [a, b] = [await center(from), "x" in to ? to : await center(to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
const play = async (page: Page, text: string) => {
  await page.getByLabel("Type a move").fill(text);
  await button(page, "Play").click();
};

test("from an empty board to a won, saved and analyzed game @core", async ({ page }) => {
  test.slow();
  await open(page);
  await expect(page.locator("#main [data-square] [data-piece]")).toHaveCount(0);
  await expect(fen(page)).toHaveValue("8/8/8/8/8/8/8/8 w - - 0 1");
  await expect(ready(page)).toContainText("Add a white king and a black king to continue.");
  await put(page, { h1: "wK", a6: "wR", b1: "wR", g8: "bK" });
  await expect(ready(page)).toContainText("Ready to play");
  expect(await engineStarted(page)).toBe(false);

  await button(page, "Play computer").click();
  await page.getByLabel("Strength").selectOption("Beginner");
  await button(page, "Start playing").click();
  await play(page, "Rb7");
  await expect(page.getByText("Your move", { exact: true })).toBeVisible({ timeout: 45_000 });
  await expect(moves(page).getByRole("button")).toHaveCount(2);
  // Nothing on the screen helps before it is asked to.
  await expect(page.getByRole("img", { name: /^Evaluation/ })).toHaveCount(0);
  await expect(page.locator("#main [data-badge]")).toHaveCount(0);
  await play(page, "Ra8#");
  await expect(page.getByRole("heading", { name: "You won" })).toBeVisible();
  await expect(page.getByText("White wins by checkmate.")).toBeVisible();

  await button(page, "Save position").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Two rooks");
  await button(page, "Save").click();
  await expect(page.getByText("“Two rooks” is saved in this browser.")).toBeVisible();

  await page.goto("/studio");
  await button(page, "Saved positions").click();
  await expect(page.getByText(/White to move, 3 moves played/)).toBeVisible();
  await button(page, "Analyze Two rooks").click();
  await expect(moves(page).getByRole("button")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "The move played" })).toContainText("Best", { timeout: 60_000 });
  await expect(page.getByRole("table", { name: "Move quality for each player" })).toBeVisible();
  await expect(page.getByText("There is no next move")).toBeVisible();

  // Practice is not a game of the person, and never becomes one.
  await page.goto("/dashboard");
  await expect(page.getByText("Two rooks")).toHaveCount(0);
  const stored = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const request = indexedDB.open("chess-analysis:guest");
        request.onsuccess = () => {
          const tx = request.result.transaction(["games", "analyses", "positions"]);
          Promise.all(["games", "analyses", "positions"].map((t) => new Promise<number>((done) => (tx.objectStore(t).count().onsuccess = (e) => done((e.target as IDBRequest<number>).result))))).then(resolve);
        };
      }),
  );
  expect(stored).toEqual([0, 0, 1]);
});

test.describe("the editor", () => {
  test("places all twelve pieces, again and again, by click, drag and key", async ({ page }) => {
    await open(page);
    const codes = ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"];
    await put(page, Object.fromEntries(codes.map((code, i) => [`${"abcdef"[i % 6]}${i < 6 ? 4 : 5}`, code])));
    await expect(fen(page)).toHaveValue("8/8/8/kqrbnp2/KQRBNP2/8/8/8 w - - 0 1");
    await spare(page, "wQ").click();
    for (const s of ["a1", "b1", "c1", "d1", "e1"]) await square(page, s).click();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-spare="wQ"] [role=button]')).toHaveAttribute("aria-pressed", "false");
    await expect(fen(page)).toHaveValue("8/8/8/kqrbnp2/KQRBNP2/8/8/QQQQQ3 w - - 0 1");

    await drag(page, spare(page, "bN"), square(page, "h8"));
    await expect(piece(page, "h8")).toHaveAttribute("data-piece", "bN");
    await drag(page, square(page, "h8"), square(page, "a1"));
    await expect(piece(page, "a1")).toHaveAttribute("data-piece", "bN");
    await expect(piece(page, "h8")).toHaveCount(0);
    await drag(page, square(page, "a1"), { x: 5, y: 500 });
    await expect(piece(page, "a1")).toHaveCount(0);
    await square(page, "b1").click({ button: "right" });
    await expect(piece(page, "b1")).toHaveCount(0);
    await button(page, "Eraser").click();
    await square(page, "c1").click();
    await page.keyboard.press("Escape");
    await square(page, "d1").click();
    await square(page, "d8").click();
    await expect(piece(page, "d8")).toHaveAttribute("data-piece", "wQ");
    await expect(fen(page)).toHaveValue("3Q4/8/8/kqrbnp2/KQRBNP2/8/8/4Q3 w - - 0 1");

    await square(page, "e1").click();
    await page.keyboard.press("Delete");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("p");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("N");
    await expect(fen(page)).toHaveValue("3Q4/8/8/kqrbnp2/KQRBNP2/8/3Np3/8 w - - 0 1");
    await expect(page.getByText("White knight on d2.")).toBeAttached();
  });

  test("undoes, redoes, swaps, clears, and restores the start with its castling rights", async ({ page }) => {
    await open(page);
    await button(page, "Start position").click();
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    await expect(fen(page)).toHaveValue(start);
    await square(page, "h1").click({ button: "right" });
    await expect(page.getByLabel("White kingside")).not.toBeChecked();
    await expect(page.getByLabel("White kingside")).toBeDisabled();
    await expect(page.getByLabel("White queenside")).toBeChecked();
    await page.keyboard.press("Control+z");
    await expect(fen(page)).toHaveValue(start);
    await page.keyboard.press("Control+Shift+z");
    await expect(page.getByLabel("White kingside")).not.toBeChecked();
    await button(page, "Undo").click();
    await button(page, "Flip board").click();
    await expect(fen(page)).toHaveValue(start);
    await page.getByRole("group", { name: "Side to move" }).getByText("Black").click();
    await expect(fen(page)).toHaveValue(start.replace(" w ", " b "));
    await button(page, "Swap colors").click();
    await expect(fen(page)).toHaveValue("RNBKQBNR/PPPPPPPP/8/8/8/8/pppppppp/rnbkqbnr b - - 0 1".replace("RNBKQBNR", "RNBQKBNR").replace("rnbkqbnr", "rnbqkbnr"));
    await button(page, "Clear board").click();
    await expect(fen(page)).toHaveValue("8/8/8/8/8/8/8/8 w - - 0 1");
  });

  test("says what is wrong, marks the squares, and keeps the work", async ({ page }) => {
    await open(page);
    await put(page, { e4: "wK", e5: "bK", a8: "wP" });
    await expect(ready(page)).toContainText("The two kings cannot stand next to each other.");
    await expect(ready(page)).toContainText("Move the pawn on a8 away from the last rank.");
    for (const name of ["Play computer", "Play both sides", "Analyze position", "Copy"]) await expect(button(page, name)).toBeDisabled();
    await expect(square(page, "e4").locator("[style*=inset]")).toHaveCount(1);
    await button(page, "Save position").click();
    await page.getByRole("textbox", { name: "Name" }).fill("Half an idea");
    await button(page, "Save").click();
    await page.reload();
    await button(page, "Saved positions").click();
    await expect(page.getByText(/Draft, not playable yet/)).toBeVisible();
    await expect(button(page, "Play Half an idea")).toBeDisabled();
    await button(page, "Edit Half an idea").click();
    await expect(fen(page)).toHaveValue("P7/8/8/4k3/4K3/8/8/8 w - - 0 1");

    await fen(page).fill("4k3/4r3/8/8/8/8/8/4K3 b - - 0 1");
    await button(page, "Load").click();
    await expect(page.getByRole("alert").filter({ hasText: "White is in check. White must move first. The board was not changed." })).toBeVisible();
    await expect(piece(page, "a8")).toHaveAttribute("data-piece", "wP");
    await fen(page).fill("4k3/4r3/8/8/8/8/8/4K3 w - - 0 1");
    await button(page, "Load").click();
    await expect(ready(page)).toContainText("White is in check and has to answer it.");
    await page.getByRole("group", { name: "Side to move" }).getByText("Black").click();
    await ready(page).getByRole("button", { name: "Let White move" }).click();
    await expect(ready(page)).toContainText("Ready to play");
  });

  test("sets en passant, the clock and the move number", async ({ page }) => {
    await open(page);
    await put(page, { e1: "wK", e8: "bK", e5: "wP", d5: "bP" });
    await page.getByText("Advanced settings").click();
    await page.getByLabel("Move number").fill("31");
    await page.getByLabel("Move number").press("Enter");
    await page.getByLabel("En passant square").selectOption("d6");
    await expect(fen(page)).toHaveValue("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 31");
    await button(page, "Play both sides").click();
    await play(page, "exd6");
    await expect(piece(page, "d5")).toHaveCount(0);
  });
});

test.describe("playing both sides", () => {
  test("keeps to the rules, promotes to any piece and keeps variations", async ({ page }) => {
    await open(page, "4k3/P6p/8/8/8/8/4p3/4K3 w - - 0 50");
    await button(page, "Play both sides").click();
    expect(await engineStarted(page)).toBe(false);
    await drag(page, square(page, "a7"), square(page, "b8"));
    await expect(moves(page)).toHaveCount(0);
    await square(page, "a7").click();
    await expect(square(page, "a8").locator("[style*=radial]")).toHaveCount(1);
    await square(page, "a8").click();
    await page.getByRole("dialog", { name: "Promote the pawn to" }).getByRole("button", { name: "knight" }).click();
    await expect(piece(page, "a8")).toHaveAttribute("data-piece", "wN");
    await play(page, "Kd7");
    await play(page, "Kxe2");
    await expect(moves(page)).toContainText("Kxe2");
    await button(page, "Undo move").click();
    await expect(moves(page)).not.toContainText("Kxe2");
    await button(page, "Redo move").click();
    await expect(moves(page)).toContainText("Kxe2");

    await button(page, "First position").click();
    await play(page, "a8=Q+");
    await expect(moves(page).getByRole("button", { name: /a8=Q/ })).toHaveAttribute("aria-current", "step");
    await expect(moves(page)).toContainText("Kxe2");
    const [file] = await Promise.all([page.waitForEvent("download"), button(page, "Export PGN").click()]);
    const text = readFileSync(await file.path(), "utf8");
    expect(text).toContain("50. a8=N (50. a8=Q+) 50... Kd7 51. Kxe2 *");
    expect(buildGame(splitPgn(text)[0]).moves.map((m) => m.uci)).toEqual(["a7a8n", "e8d7", "e1e2"]);

    await button(page, "Make this the main line").click();
    await expect(moves(page).locator("li").first()).toContainText("a8=Q+");
    await button(page, "Edit position").click();
    await button(page, "Edit current position").click();
    await expect(fen(page)).toHaveValue("Q3k3/7p/8/8/8/8/4p3/4K3 b - - 0 50");
    await button(page, "Back to the game").click();
    await expect(moves(page)).toContainText("Kxe2");
    await button(page, "Edit position").click();
    await button(page, "Edit starting position").click();
    await expect(fen(page)).toHaveValue("4k3/P6p/8/8/8/8/4p3/4K3 w - - 0 50");
    await button(page, "Analyze position").click();
    await expect(page.getByRole("dialog", { name: "Replace the game you played?" })).toBeVisible();
    await button(page, "Keep it").click();
    await button(page, "Back to the game").click();
    await expect(moves(page)).toContainText("Kxe2");

    // The exported game opens in the analyzer like any other.
    await paste(page, text);
    await button(page, "It is a study position").click();
    await expect(moves(page).getByRole("button", { name: /a8=N/ })).toBeVisible();
  });

  test("stalemate, and a draw that can be claimed after three repetitions", async ({ page }) => {
    await open(page, "7k/8/6K1/5Q2/8/8/8/8 w - - 0 1");
    await button(page, "Play both sides").click();
    await play(page, "Qf7");
    await expect(page.getByRole("heading", { name: "A draw" })).toBeVisible();
    await expect(page.getByText("Draw by stalemate.")).toBeVisible();
    await button(page, "Undo move").click();
    for (const m of ["Qe5", "Kg8", "Qf5", "Kh8", "Qe5", "Kg8", "Qf5", "Kh8"]) await play(page, m);
    await button(page, "Claim a draw").click();
    await expect(page.getByText("Draw by threefold repetition.")).toBeVisible();
  });
});

test.describe("against the computer", () => {
  test("it moves first when it has to, and take back, switching and leaving all stop it", async ({ page }) => {
    test.slow();
    await open(page, "4k3/4p3/8/8/8/8/4P3/4K3 b - - 0 1");
    await button(page, "Play computer").click();
    await page.getByRole("group", { name: "You play" }).getByText("White").click();
    await page.getByLabel("Strength").selectOption("Maximum strength");
    await button(page, "Start playing").click();
    await expect(page.getByText("Computer is thinking")).toBeVisible();
    await expect(page.getByText("Your move", { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(moves(page).getByRole("button")).toHaveCount(1);
    await expect(button(page, "Undo move")).toBeDisabled();

    await play(page, "e4");
    await expect(page.getByText("Computer is thinking")).toBeVisible();
    await button(page, "Undo move").click();
    await expect(page.getByText("Your move", { exact: true })).toBeVisible();
    await page.waitForTimeout(5000);
    await expect(moves(page).getByRole("button")).toHaveCount(1);

    await button(page, "Hint").click();
    await expect(page.getByText(/Look at the piece on e[12]/)).toBeVisible({ timeout: 15_000 });
    await button(page, "Show the move").click();
    await expect(page.getByText("The arrow shows the best move.")).toBeVisible();

    await button(page, "Switch sides").click();
    await expect(page.getByText("Maximum strength, you are Black")).toBeVisible();
    await expect(moves(page).getByRole("button")).toHaveCount(2, { timeout: 15_000 });
    await button(page, "Resign").click();
    await expect(page.getByRole("heading", { name: "You lost" })).toBeVisible();
    await expect(page.getByText("White wins by resignation.")).toBeVisible();
    await button(page, "Undo move").click();
    await expect(page.getByRole("heading", { name: "You lost" })).toHaveCount(0);
    await button(page, "Play again").or(button(page, "Restart")).click();
    await expect(moves(page).getByRole("button")).toHaveCount(0);
  });
});

test.describe("analysis", () => {
  test("shows three lines at once, judges moves and keeps other tries", async ({ page }) => {
    test.slow();
    await open(page, "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3");
    await button(page, "Analyze position").click();
    const next = page.getByRole("region", { name: "Best moves now" });
    await expect(next.getByRole("listitem")).toHaveCount(3, { timeout: 45_000 });
    await expect(next.getByText(/^Depth \d+$/)).toBeVisible({ timeout: 45_000 });
    await play(page, "d6");
    const verdict = page.getByRole("region", { name: "The move played" });
    await expect(verdict).toContainText("Blunder", { timeout: 60_000 });
    await expect(page.locator("#main [data-badge]")).toHaveAttribute("data-badge", "blunder");
    await expect(page.locator("#main [data-badge]")).toHaveAttribute("data-at", "d6");
    await expect(next).toContainText("White has mate in 1");
    await play(page, "Qxf7");
    await expect(next).toContainText("Checkmate, White wins");
    await button(page, "First position").click();
    await play(page, "Nf6");
    await expect(moves(page)).toContainText("Qxf7#");
    await expect(moves(page).getByRole("button", { name: /Nf6/ })).toHaveAttribute("aria-current", "step");
    await page.getByLabel("Judge my moves").uncheck();
    await expect(page.locator("#main [data-badge]")).toHaveCount(0);
    await page.getByRole("checkbox", { name: /^Engine/ }).uncheck();
    await expect(next).toContainText("The engine is off.");
    await expect(page.getByRole("img", { name: /^Evaluation/ })).toHaveCount(0);
  });

  test("the analyzer hands over what is on its board and keeps its game", async ({ page }) => {
    await paste(page, MISSED);
    await moves(page).getByRole("button", { name: /Qh5/ }).click();
    await page.getByRole("link", { name: "Open in Position Studio" }).click();
    await expect(fen(page)).toHaveValue("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3");
    await button(page, "Clear board").click();
    await page.goBack();
    await expect(moves(page).getByRole("button")).toHaveCount(8);
  });
});

test("a checkmate puzzle is solved before it is shown", async ({ page }) => {
  await open(page);
  await button(page, "Generate").click();
  await page.getByLabel("Kind of position").selectOption("Checkmate practice");
  await page.getByRole("dialog").getByRole("button", { name: "Generate" }).click();
  await expect(ready(page)).toContainText(/mates in [234]\. Checked with Stockfish\./, { timeout: 45_000 });
  await button(page, "Show solution").click();
  await expect(ready(page)).toContainText("#");
  await button(page, "Undo").click();
  await expect(fen(page)).toHaveValue("8/8/8/8/8/8/8/8 w - - 0 1");
});

test("the library renames, copies, marks, finds, exports and deletes", async ({ page }) => {
  await open(page, "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1");
  await button(page, "Save position").click();
  await button(page, "Save").click();
  await expect(page.getByText("Give it a name, so you can find it again.")).toBeVisible();
  await page.getByRole("textbox", { name: "Name" }).fill("Pawn");
  await page.getByLabel("Notes").fill("Keep the opposition");
  await button(page, "Save").click();
  await square(page, "e2").click({ button: "right" });
  await put(page, { d2: "wQ" });
  await button(page, "Save changes").click();
  await button(page, "Saved positions").click();
  await button(page, "Duplicate Pawn").click();
  await expect(page.getByRole("heading", { name: "Pawn (copy)" })).toBeVisible();
  await button(page, "Add Pawn to favorites").click();
  await page.getByLabel("Favorites only").check();
  await expect(page.getByRole("dialog").getByRole("listitem")).toHaveCount(1);
  await page.getByLabel("Favorites only").uncheck();
  await button(page, "Rename Pawn (copy)").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Queen");
  await button(page, "Save").click();
  await page.getByLabel("Search").fill("queen opposition");
  await expect(page.getByRole("dialog").getByRole("listitem")).toHaveCount(1);
  const [file] = await Promise.all([page.waitForEvent("download"), button(page, "Export Queen").click()]);
  expect(readFileSync(await file.path(), "utf8").trim()).toBe("4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1");
  await button(page, "Delete Queen").click();
  await button(page, "Delete for good").click();
  await page.getByLabel("Search").fill("");
  await expect(page.getByRole("dialog").getByRole("listitem")).toHaveCount(1);
  await button(page, "Play Pawn").click();
  await button(page, "Play both sides instead").click();
  await expect(page.getByRole("heading", { level: 1, name: "Play both sides" })).toBeVisible();
});

test("is heard like the rest of the app, and only when something happens", async ({ page }) => {
  await listen(page);
  await open(page);
  await page.waitForLoadState("networkidle");
  await spare(page, "wQ").click();
  expect(await take(page)).toEqual(["pickUp"]);
  await square(page, "d4").click();
  expect(await take(page)).toEqual(["move"]);
  await page.keyboard.press("Escape");
  await square(page, "d4").click({ button: "right" });
  expect(await take(page)).toEqual(["takeOff"]);
  await button(page, "Undo").click();
  await button(page, "Start position").click();
  expect(await take(page)).toEqual([]);
  await button(page, "Clear board").click();
  expect(await take(page)).toEqual(["start"]);
  await button(page, "Mute sounds").click();
  await put(page, { a1: "wK" });
  expect(await take(page)).toEqual([]);
  await button(page, "Turn sounds on").click();

  await open(page, "3rk3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  await page.waitForLoadState("networkidle");
  await button(page, "Play both sides").click();
  await page.waitForTimeout(900);
  await take(page);
  await play(page, "O-O");
  expect(await take(page)).toEqual(["castle"]);
  await play(page, "Rd1");
  expect(await take(page)).toEqual(["move"]);
  await button(page, "Undo move").click();
  expect(await take(page)).toEqual([]);
  await play(page, "Kf5");
  expect(await take(page)).toEqual(["illegal"]);
});

test("a move gets its badge and its sound together, once the engine has judged it", async ({ page }) => {
  test.slow();
  await listen(page);
  await open(page, "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3");
  await button(page, "Play both sides").click();
  await page.getByLabel("Judge my moves").check();
  await page.waitForTimeout(900);
  await take(page);
  await play(page, "d6");
  await expect(page.locator("#main [data-badge=blunder]")).toBeVisible({ timeout: 60_000 });
  expect(await take(page)).toEqual(["move", "blunder"]);
  await button(page, "Previous move").click();
  await button(page, "Next move").click();
  expect(await take(page)).toEqual(["move", "blunder"]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("tap to choose and tap to place, drag with a finger, and the page stays where it is", async ({ page, context }) => {
    await open(page);
    await spare(page, "wK").tap();
    await expect(page.locator('[data-spare="wK"] [role=button]')).toHaveAttribute("aria-pressed", "true");
    await square(page, "e1").tap();
    await spare(page, "bK").tap();
    await square(page, "e8").tap();
    await expect(fen(page)).toHaveValue("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
    await expect(ready(page)).toContainText("insufficient material");

    const touch = await context.newCDPSession(page);
    const middle = async (l: ReturnType<typeof square>) => {
      const b = (await l.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const swipe = async (a: { x: number; y: number }, b: { x: number; y: number }) => {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [a] });
      // As fast as a screen reports a finger, not faster.
      for (let i = 1; i <= 8; i++) {
        await page.waitForTimeout(16);
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }] });
      }
      await page.waitForTimeout(16);
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await swipe(await middle(spare(page, "wQ")), await middle(square(page, "d4")));
    await expect(piece(page, "d4")).toHaveAttribute("data-piece", "wQ");
    await swipe(await middle(square(page, "d4")), await middle(square(page, "d1")));
    await expect(fen(page)).toHaveValue("4k3/8/8/8/8/8/8/3QK3 w - - 0 1");
    expect(await page.evaluate(() => scrollY)).toBe(0);

    await button(page, "Play computer").tap();
    const sheet = (await page.getByRole("dialog").boundingBox())!;
    expect(Math.round(sheet.y + sheet.height)).toBe(844);
    expect(sheet.width).toBe(390);
  });
});

test.describe("fits", () => {
  const FEN = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 6 5";
  for (const [width, height] of [[320, 568], [360, 740], [390, 844], [430, 932], [768, 1024], [1024, 768], [1366, 768], [1440, 900], [1920, 1080], [844, 390]]) {
    test(`${width} by ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, FEN);
      const check = async (where: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
        const [a, h] = [(await square(page, "a8").boundingBox())!, (await square(page, "h1").boundingBox())!];
        expect(Math.abs(h.x + h.width - a.x - (h.y + h.height - a.y)), `${where} is square`).toBeLessThan(4);
        expect(h.y + h.height, `${where} is visible`).toBeLessThanOrEqual(height);
        expect(h.x + h.width - a.x, `${where} is large`).toBeGreaterThan(Math.min(width, height) * 0.68);
      };
      await check("editor");
      if (width < 1024) for (const b of await page.locator("#main button:visible").all()) expect((await b.boundingBox())!.height, (await b.getAttribute("aria-label")) ?? (await b.innerText())).toBeGreaterThanOrEqual(44);
      await button(page, "Play both sides").click();
      await play(page, "d3");
      await check("game");
    });
  }
});

test("every state is accessible", async ({ page }) => {
  const check = async () => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
  await open(page);
  await check();
  await put(page, { e4: "wK", e5: "bK" });
  await check();
  await open(page, "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1");
  await button(page, "Play computer").click();
  await check();
  await page.keyboard.press("Escape");
  await button(page, "Play both sides").click();
  await play(page, "e4");
  await check();
  await button(page, "Save position").click();
  await page.getByRole("textbox", { name: "Name" }).fill("A");
  await check();
  await button(page, "Save").click();
  await button(page, "Saved positions").click();
  await expect(button(page, "Edit A")).toBeVisible();
  await check();
});
