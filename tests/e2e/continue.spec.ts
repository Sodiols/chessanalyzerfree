import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { Chess } from "chess.js";
import { positionsOf, type Game } from "../../src/domain/game";
import { buildGame, splitPgn } from "../../src/domain/pgn";
import type { GameAnalysis } from "../../src/features/analysis/analyze-game";
import { ANNOTATED, CUSTOM_BLACK, FOOLS_MATE } from "../fixtures/games";
import { heard, listen, take } from "./listen";
import { openFixture } from "./seed";
import { analyze, bar, expect, MISSED, moves, paste, test } from "./support";

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const result = (page: Page) => page.getByRole("region", { name: "Result" });
const dialog = (page: Page) => page.getByRole("dialog");
const yours = (page: Page) => expect(page.getByText("Your move", { exact: true })).toBeVisible({ timeout: 45_000 });
const play = async (page: Page, text: string) => {
  await page.getByLabel("Type a move").fill(text);
  await button(page, "Play").click();
};
/** The analyzer has a field for moves as well, so nothing is typed before the new screen is there. */
const begun = (page: Page, mode: string) => expect(page.getByRole("heading", { level: 1, name: mode })).toBeVisible();
/** The pieces on the board as the first field of a FEN. */
const placement = (page: Page, scope = "#main") =>
  page.evaluate((scope) => {
    const root = document.querySelector(scope)!;
    return [8, 7, 6, 5, 4, 3, 2, 1]
      .map((rank) =>
        [..."abcdefgh"]
          .map((file) => {
            const code = root.querySelector(`[data-square="${file}${rank}"] [data-piece]`)?.getAttribute("data-piece");
            return code ? (code[0] === "w" ? code[1] : code[1].toLowerCase()) : "1";
          })
          .join("")
          .replace(/1+/g, (gap) => String(gap.length)),
      )
      .join("/");
  }, scope);
const stored = (page: Page, tables = ["games", "analyses"]) =>
  page.evaluate(
    (tables) =>
      new Promise<unknown[][]>((resolve) => {
        const request = indexedDB.open("chess-analysis:guest");
        request.onsuccess = () => {
          const tx = request.result.transaction(tables);
          void Promise.all(tables.map((t) => new Promise<unknown[]>((done) => (tx.objectStore(t).getAll().onsuccess = (e) => done((e.target as IDBRequest<unknown[]>).result))))).then((rows) => (request.result.close(), resolve(rows)));
        };
      }),
    tables,
  );

test("a real game: from a blunder to a finished, compared and untouched continuation", async ({ page }) => {
  test.setTimeout(240_000);
  // 1, 2. A real Lichess game of 125 half-moves, analyzed by the engine.
  await paste(page, readFileSync("tests/fixtures/lichess-q7ZvsdUF.pgn", "utf8"));
  await analyze(page);
  const [[game], [analysis]] = (await stored(page)) as [Game[], GameAnalysis[]];
  const before = JSON.stringify(await stored(page));
  // 3. A blunder that the analysis confirmed, not a prepared one.
  const blunder = analysis.assessments.find((a) => a.label === "blunder")!;
  const move = game.moves[blunder.ply - 1];
  const fens = positionsOf(game.startFen, game.moves);
  await page.goto(`/analyzer?game=${encodeURIComponent(game.id)}&ply=${blunder.ply}`);
  await expect(moves(page).locator("[aria-current]")).toContainText(move.san);
  await page.getByRole("tab", { name: "Moments" }).click();
  // 4, 5. The position is the one before the move, to the square.
  await page.getByRole("region", { name: "Insight" }).getByRole("button", { name: "Try a different move" }).click();
  await expect(dialog(page)).toContainText(`In the game: ${move.san} Blunder`);
  await expect(dialog(page)).toContainText(`Move ${move.moveNumber}, ${move.side === "w" ? "White" : "Black"} to move`);
  // 6.
  await expect(dialog(page).getByRole("radio", { name: "Stockfish" })).toBeChecked();
  await dialog(page).getByText("Assisted").click();
  await dialog(page).getByLabel("Difficulty").selectOption("Beginner");
  await button(page, "Start playing").click();
  await yours(page);
  await expect.poll(() => placement(page)).toBe(fens[blunder.ply - 1].split(" ")[0]);
  // 7, 8. Another legal move, then more of them.
  const legal = (fen: string, not?: string) => {
    const chess = new Chess(fen);
    return chess.moves({ verbose: true }).filter((m) => m.lan !== not && !m.promotion)[0];
  };
  const first = legal(fens[blunder.ply - 1], move.uci);
  await play(page, first.san);
  await yours(page);
  await expect(moves(page).getByRole("button")).toHaveCount(2);
  await button(page, "Hint").click();
  await expect(page.getByText(/Look at the piece on/)).toBeVisible({ timeout: 20_000 });
  // 9. Named, and there again after a reload.
  await button(page, "Save continuation").click();
  await page.getByLabel("Name").fill("Second chance");
  await button(page, "Save").click();
  await expect(page.getByText("Saved as “Second chance”")).toBeVisible();
  await expect.poll(() => placement(page)).not.toBe("8/8/8/8/8/8/8/8");
  const position = await placement(page);
  await page.reload();
  await yours(page);
  await expect.poll(() => placement(page)).toBe(position);
  await page.goto("/training");
  const list = page.getByRole("region", { name: "Continue practicing" });
  await expect(list).toContainText("Second chance");
  await expect(list).toContainText(`From move ${move.moveNumber}. Beginner`);
  await list.getByRole("link", { name: /^Resume Second chance/ }).click();
  await yours(page);
  // 10.
  await button(page, "Resign").click();
  await expect(result(page)).toContainText("wins by resignation");
  await expect(result(page)).toContainText("Help used: 1 hint.");
  // 11.
  await expect(result(page).getByText("Comparing your decisions in both games")).toHaveCount(0, { timeout: 90_000 });
  await expect(result(page).getByRole("row", { name: /^Blunders/ })).toContainText(/\d/);
  await button(page, "Analyze my continuation").click();
  await expect(page.getByRole("region", { name: "The move played" }).locator("[data-mark]")).toBeVisible({ timeout: 60_000 });
  await button(page, "Back to the result").click();
  // 12.
  await result(page).getByRole("link", { name: "Compare both games" }).click();
  const [original, mine] = [page.getByRole("region", { name: "Original game" }), page.getByRole("region", { name: "Your continuation" })];
  await expect(page.getByText("Analyzing both games with the same settings")).toHaveCount(0, { timeout: 90_000 });
  await expect.poll(() => placement(page, "[aria-label='Original game']")).toBe(fens[blunder.ply - 1].split(" ")[0]);
  await page.getByRole("group", { name: "Both games" }).getByRole("button", { name: "Next move" }).click();
  await expect(original).toContainText(move.san);
  await expect(original).toContainText("Blunder");
  await expect(mine).toContainText(first.san);
  await expect(mine).toContainText("The games part here");
  await expect.poll(() => placement(page, "[aria-label='Original game']")).toBe(fens[blunder.ply].split(" ")[0]);
  await page.keyboard.press("End");
  await expect(original).toContainText(`Ended ${game.result}`);
  await expect(mine).toContainText("Ended");
  // 13. The analyzer as it was left.
  await page.getByRole("link", { name: "Return to original game" }).click();
  await expect(page.getByText(/^Analysis complete/)).toBeVisible();
  await expect(page.getByRole("tab", { name: "Moments" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: `${move.san} Blunder` })).toBeVisible();
  // 14.
  expect(JSON.stringify(await stored(page))).toBe(before);
});

test("the missed mate is found this time, and the result says only what is true @core", async ({ page }) => {
  await paste(page, MISSED);
  await page.getByLabel("Which side were you?").selectOption("w");
  await analyze(page);
  await moves(page).getByRole("button", { name: /Nc3/ }).click();
  await page.getByRole("region", { name: "Insight" }).getByRole("button", { name: "Try a different move" }).click();
  await button(page, "Start playing").click();
  await expect(page.getByRole("heading", { level: 1, name: "Real game" })).toBeVisible();
  // A real game gives nothing away and takes nothing back.
  for (const name of ["Hint", "Undo move", "Retry last decision"]) await expect(button(page, name)).toHaveCount(0);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByText(/evaluation|Nc3|best move/i)).toHaveCount(0);
  await play(page, "Qxf7#");
  await expect(result(page).getByRole("heading", { name: "From a loss to a win." })).toBeVisible();
  await expect(result(page).getByRole("row", { name: /^Result/ })).toContainText("LossWin");
  await expect(result(page)).toContainText("not your opponent from the game");
  await expect(result(page).getByText("Comparing your decisions in both games")).toHaveCount(0, { timeout: 90_000 });
  await expect(result(page).getByRole("row", { name: /^Blunders/ })).toContainText("10");
  await button(page, "Increase difficulty").click();
  await expect(page.getByText("Advanced, you are White")).toBeVisible();
  await expect(moves(page)).toHaveCount(0);
  await page.goto("/continue");
  await expect(page.getByRole("region", { name: "Finished continuations" }).getByRole("listitem")).toHaveCount(1);
  await page.goto("/dashboard");
  await expect(page.getByText("Stockfish")).toHaveCount(0);
});

test.describe("where it starts", () => {
  const begin = async (page: Page, mode: "Real game" | "Assisted" | "both" = "both") => {
    if (mode === "both") await dialog(page).getByText("I play both sides").click();
    else await dialog(page).getByText(mode, { exact: true }).click();
    await button(page, "Start playing").click();
    await begun(page, { both: "Free exploration", Assisted: "Assisted practice", "Real game": "Real game" }[mode]);
  };

  test("from every entry point, before or after the move and never one off", async ({ page }) => {
    const game = await openFixture(page, "labels", "&ply=10");
    const fens = positionsOf(game.startFen, game.moves).map((f) => f.split(" ")[0]);
    const here = `/analyzer?game=${encodeURIComponent(game.id)}&ply=10&side=w`;
    const check = async (ply: number) => {
      await begin(page);
      await expect.poll(() => placement(page)).toBe(fens[ply]);
      await page.goto(here);
      await expect(moves(page).locator("[aria-current]")).toHaveText(/Qd4/);
    };
    await page.goto(here);
    await page.getByRole("group", { name: "Replay" }).getByRole("button", { name: "Continue from here" }).click();
    await check(10);
    await page.getByRole("region", { name: "Insight" }).getByRole("button", { name: "Continue from here" }).click();
    await check(10);
    await page.getByRole("region", { name: "Insight" }).getByRole("button", { name: "Try a different move" }).click();
    await check(9);
    await moves(page).getByRole("button", { name: /Nxe5/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Try a different move" }).click();
    await check(8);
    await moves(page).getByRole("button", { name: /Nxe5/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Continue from here" }).click();
    await check(9);
    await moves(page).getByRole("button", { name: /^e5/ }).click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Try a different move" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("tab", { name: "Moments" }).click();
    const panel = page.getByRole("tabpanel", { name: "Moments" });
    await panel.getByRole("button", { name: "Try a different move" }).click();
    await check(9);
    await page.getByRole("complementary", { name: "Game" }).getByRole("button", { name: "Try a different move" }).click();
    await check(8);
    await page.goto(`/training/retry?game=${encodeURIComponent(game.id)}&ply=10`);
    await button(page, "Show the answer").click();
    await page.getByRole("link", { name: "Play it out" }).click();
    await check(9);
  });

  test("a side line, the first move, Black's first move and a finished game", async ({ page }) => {
    await paste(page, FOOLS_MATE);
    await analyze(page);
    await page.getByLabel("Type a move").fill("d4");
    await page.getByLabel("Type a move").press("Enter");
    await expect(page.getByText("You are exploring a side line")).toBeVisible();
    await page.getByRole("group", { name: "Replay" }).getByRole("button", { name: "Continue from here" }).click();
    await expect(dialog(page)).toContainText("Move 1, Black to move");
    await begin(page);
    await expect.poll(() => placement(page)).toBe("rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR");
    await play(page, "d5");
    await page.getByRole("link", { name: "Return to original game" }).click();
    await page.getByRole("button", { name: "Last position" }).click();
    await expect(button(page, "Continue from here").first()).toBeDisabled();

    await paste(page, CUSTOM_BLACK);
    await button(page, "It is a study position").click();
    await expect(moves(page)).toBeVisible();
    await page.getByRole("group", { name: "Replay" }).getByRole("button", { name: "Continue from here" }).click();
    await expect(dialog(page)).toContainText("Move 57, Black to move");
  });

  test("opening and closing the setup changes nothing, and the level is remembered", async ({ page }) => {
    await openFixture(page, "labels", "&ply=10");
    const before = JSON.stringify(await stored(page, ["games", "analyses", "continuations"]));
    const open = () => page.getByRole("region", { name: "Insight" }).getByRole("button", { name: "Continue from here" }).click();
    await open();
    await button(page, "Cancel").click();
    await expect(moves(page).locator("[aria-current]")).toHaveText(/Qd4/);
    expect(JSON.stringify(await stored(page, ["games", "analyses", "continuations"]))).toBe(before);
    await open();
    await dialog(page).getByLabel("Difficulty").selectOption("Casual");
    await button(page, "Start playing").click();
    await begun(page, "Real game");
    await page.getByRole("link", { name: "Return to original game" }).click();
    await expect(moves(page).locator("[aria-current]")).toHaveText(/Qd4/);
    // No move was made, so nothing was kept.
    await expect.poll(async () => (await stored(page, ["continuations"]))[0].length).toBe(0);
    await open();
    await expect(dialog(page).getByLabel("Difficulty")).toHaveValue("2");
  });
});

test("free exploration keeps several lines and compares them with the engine on request", async ({ page }) => {
  test.slow();
  await paste(page, ANNOTATED);
  await expect(moves(page)).toBeVisible();
  await page.goto(`${page.url()}&ply=6&play=here`);
  await dialog(page).getByText("I play both sides").click();
  await button(page, "Start playing").click();
  await begun(page, "Free exploration");
  await play(page, "d3");
  await play(page, "Nf6");
  await button(page, "First position").click();
  await play(page, "O-O");
  await expect(moves(page)).toContainText("O-O");
  await button(page, "Undo move").click();
  await expect(moves(page)).not.toContainText("O-O");
  await button(page, "Redo move").click();
  expect(await page.evaluate(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("stockfish")).length)).toBeLessThan(20);
  await page.getByLabel("Show best moves").check();
  await expect(page.getByRole("region", { name: "Best moves now" }).getByRole("listitem")).toHaveCount(3, { timeout: 45_000 });
  await page.reload();
  await expect(moves(page)).toContainText("Nf6");
  await expect(moves(page)).toContainText("O-O");
  const [file] = await Promise.all([page.waitForEvent("download"), button(page, "Download PGN").click()]);
  const text = readFileSync(await file.path(), "utf8");
  expect(text.replace(/\s+/g, " ")).toContain("4. d3 (4. O-O) 4... Nf6 *");
  expect(buildGame(splitPgn(text)[0]).startFen).toBe("r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4");
  await page.getByRole("link", { name: "Open in Position Studio" }).click();
  await expect(page.getByLabel("Position as FEN")).toHaveValue(/^r1bqk1nr\/pppp1ppp\/2n5\/2b1p3\/2B1P3\/5N2\/PPPP1PPP\/RNBQ1RK1 b kq - 5 4$/);
});

test("assisted practice counts its help, and take-backs, restarts and side changes stop the computer", async ({ page }) => {
  test.slow();
  await openFixture(page, "labels", "&ply=8&play=here");
  await dialog(page).getByText("Assisted", { exact: true }).click();
  await dialog(page).getByLabel("Difficulty").selectOption("Maximum strength");
  await button(page, "Start playing").click();
  await yours(page);
  await play(page, "d3");
  await expect(page.getByText("Computer is thinking")).toBeVisible();
  await button(page, "Retry last decision").click();
  await yours(page);
  await page.waitForTimeout(5000);
  await expect(moves(page)).toHaveCount(0);
  await play(page, "d4");
  await expect(page.getByText("Computer is thinking")).toBeVisible();
  await button(page, "Restart from here").click();
  await yours(page);
  await button(page, "Hint").click();
  await expect(page.getByText(/Look at the piece on/)).toBeVisible({ timeout: 20_000 });
  await button(page, "Show the move").click();
  await page.getByLabel("Show evaluation").check();
  await expect(bar(page)).toBeVisible();
  await play(page, "O-O");
  await button(page, "Switch sides").click();
  await yours(page);
  await expect(page.getByText("Maximum strength, you are Black")).toBeVisible();
  await button(page, "Resign").click();
  await expect(result(page)).toContainText("You played both sides of this one");
  const [rows] = (await stored(page, ["continuations"])) as [{ help: Record<string, unknown>; switched: boolean }[]];
  expect(rows[0]).toMatchObject({ switched: true, help: { hints: 1, revealed: 1, takebacks: 1, evaluation: true, lines: false } });
});

test("a real game keeps quiet about the quality of a move", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels", "&ply=7&play=retry");
  await page.waitForLoadState("networkidle");
  await dialog(page).getByText("Real game").click();
  await button(page, "Start playing").click();
  await yours(page);
  await take(page);
  // The move that the analysis of this game calls brilliant.
  await play(page, "Bxc6");
  await expect(moves(page).getByRole("button")).toHaveCount(2, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const names = (await heard(page)).map((h) => h.sound);
  expect(names[0]).toBe("capture");
  for (const name of names) expect(["capture", "move", "check", "castle"]).toContain(name);
  await expect(page.locator("#main [data-badge], #main [data-mark]")).toHaveCount(0);
});

test("challenges come from the own games and keep count", async ({ page }) => {
  await paste(page, MISSED);
  await page.getByLabel("Which side were you?").selectOption("w");
  await analyze(page);
  await page.goto("/training");
  const challenges = page.getByRole("region", { name: "Play it out" });
  await expect(challenges.getByRole("heading", { name: "Can you convert this winning position?" })).toBeVisible();
  await challenges.getByRole("link", { name: /^Take it on/ }).click();
  await expect(dialog(page)).toContainText("Can you convert this winning position?");
  await expect(dialog(page)).not.toContainText("mate in 1");
  await button(page, "Start playing").click();
  await yours(page);
  await button(page, "Resign").click();
  await expect(page.getByText("Challenge not met yet.")).toBeVisible();
  await page.goto("/training");
  await expect(challenges).toContainText("Not met yet in 1 try, best result a loss");
  await challenges.getByRole("link", { name: /^Try again/ }).click();
  await button(page, "Start playing").click();
  await yours(page);
  await play(page, "Qxf7");
  await expect(page.getByText("Challenge met.")).toBeVisible();
  await page.goto("/training");
  await expect(challenges).toContainText("Met 1 of 2 tries, without help, up to Intermediate");
});

test("a deleted original, damaged data and an engine that will not load", async ({ page }) => {
  await openFixture(page, "labels", "&ply=10&play=here");
  await page.route(/stockfish-19-lite/, (route) => route.abort());
  await button(page, "Start playing").click();
  await begun(page, "Real game");
  await play(page, "Nf3");
  await expect(page.getByText("The analysis engine could not be downloaded.")).toBeVisible({ timeout: 20_000 });
  await page.unroute(/stockfish-19-lite/);
  await button(page, "Try again").click();
  await yours(page);
  const url = page.url();
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const request = indexedDB.open("chess-analysis:guest");
        request.onsuccess = () => {
          const tx = request.result.transaction(["games", "continuations"], "readwrite");
          tx.objectStore("games").clear();
          tx.objectStore("continuations").put({ id: "broken", version: 1 });
          tx.oncomplete = () => (request.result.close(), done());
        };
      }),
  );
  await page.goto(url);
  await yours(page);
  await expect(page.getByText("The original game was deleted.")).toBeVisible();
  await page.goto("/continue?id=broken");
  await expect(page.getByRole("heading", { name: "This continued game cannot be opened" })).toBeVisible();
  await page.getByRole("link", { name: "See the others" }).click();
  await expect(page.getByText("One continued game could not be read")).toBeVisible();
  const list = page.getByRole("region", { name: "Continue practicing" });
  await list.getByRole("button", { name: /^Delete/ }).click();
  await list.getByRole("button", { name: "Delete for good" }).click();
  await expect(list).toHaveCount(0);
});

/** A finished continuation of the fixture, without waiting for a computer. */
async function finished(page: Page) {
  await openFixture(page, "labels", "&ply=10&play=retry");
  await dialog(page).getByText("Real game").click();
  await dialog(page).getByLabel("Difficulty").selectOption("Beginner");
  await button(page, "Start playing").click();
  await yours(page);
  await play(page, "Qe7");
  await yours(page);
  await button(page, "Resign").click();
  await expect(result(page).getByText("Comparing your decisions in both games")).toHaveCount(0, { timeout: 90_000 });
}

test("every screen is accessible", async ({ page }) => {
  test.slow();
  const check = async (where: string) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
  await openFixture(page, "labels", "&ply=10&play=retry");
  await expect(dialog(page)).toBeVisible();
  await check("setup");
  await finished(page);
  await check("result");
  await result(page).getByRole("link", { name: "Compare both games" }).click();
  await expect(page.getByText("Analyzing both games")).toHaveCount(0, { timeout: 60_000 });
  await check("comparison");
  await page.goto("/continue");
  await expect(page.getByRole("heading", { name: "Finished continuations" })).toBeVisible();
  await check("list");
});

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1366, 768], [1920, 1080]])
  test(`the comparison fits ${width} by ${height}`, async ({ page }) => {
    test.slow();
    await finished(page);
    await page.setViewportSize({ width, height });
    const fits = async (where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
    await fits("result");
    await result(page).getByRole("link", { name: "Compare both games" }).click();
    await expect(page.getByText("Analyzing both games")).toHaveCount(0, { timeout: 60_000 });
    await fits("comparison");
    const [original, mine] = [page.getByRole("group", { name: "Original game" }), page.getByRole("group", { name: "Your continuation" })];
    if (width < 768) {
      await expect(original).toBeHidden();
      expect((await mine.boundingBox())!.width).toBeGreaterThan(width * 0.75);
      await page.getByRole("group", { name: "Both games" }).getByRole("button", { name: "Next move" }).click();
      await expect(page.getByRole("region", { name: "Your continuation" })).toContainText("Qe7");
      await page.getByText("Original", { exact: true }).first().click();
      await expect(page.getByRole("region", { name: "Original game" })).toContainText("Qd4");
      await expect(mine).toBeHidden();
    } else {
      const [a, b] = [(await original.boundingBox())!, (await mine.boundingBox())!];
      expect(Math.abs(a.width - b.width)).toBeLessThan(2);
      expect(a.y + a.height).toBeLessThanOrEqual(height);
      await button(page, "Together").click();
      await page.getByRole("group", { name: "Original game, moves" }).getByRole("button", { name: "Next move" }).click();
      await expect(page.getByRole("region", { name: "Original game" })).toContainText("Qd4");
      await expect(page.getByRole("region", { name: "Your continuation" })).toContainText("Where play began");
    }
  });
