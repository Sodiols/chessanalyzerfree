import type { Page } from "@playwright/test";
import { LABEL_TEXT } from "../../src/domain/explain";
import { labelled } from "../fixtures/labels";
import { openFixture } from "./seed";
import { expect, moves, test } from "./support";

const badge = (page: Page) => page.locator("[data-badge]");
const next = (page: Page) => page.getByRole("button", { name: "Next move" });
/** Counts entrances, so "nothing played" can be checked without racing the clock. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { entrances: string[]; cancelled: number };
    w.entrances = [];
    w.cancelled = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      if (this instanceof HTMLElement && this.dataset.badge) {
        w.entrances.push(this.dataset.badge);
        animation.oncancel = () => w.cancelled++;
      }
      return animation;
    };
  });
const entrances = (page: Page) => page.evaluate(() => (window as unknown as { entrances: string[] }).entrances);

const settled = (page: Page) => page.evaluate(() => Promise.all(document.querySelector("[data-badge]")!.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => {}));

/** Size, place and overlap of the badge against its square and the board. */
const place = (page: Page) =>
  page.evaluate(() => {
    const b = document.querySelector<HTMLElement>("[data-badge]")!;
    const rect = (e: Element) => e.getBoundingClientRect();
    const [mark, square, field] = [rect(b), rect(document.querySelector(`[data-square="${b.dataset.at}"]`)!), rect(b.parentElement!)];
    return { size: mark.width, square: square.width, x: (mark.x + mark.width / 2 - square.x) / square.width, y: (mark.y + mark.height / 2 - square.y) / square.height, inside: mark.x >= field.x - 0.1 && mark.y >= field.y - 0.1 && mark.right <= field.right + 0.1 && mark.bottom <= field.bottom + 0.1 };
  });

test("every quality appears on the piece, in the list and in words @core", async ({ page }) => {
  await watch(page);
  const game = await openFixture(page, "labels");
  const { analysis } = labelled("labels");
  await expect(badge(page)).toHaveCount(0);
  for (const a of analysis.assessments) {
    await next(page).click();
    const label = a.label!;
    await expect(badge(page)).toHaveCount(1);
    await expect(badge(page)).toHaveAttribute("data-badge", label);
    await expect(badge(page)).toHaveAttribute("data-at", game.moves[a.ply - 1].uci.slice(2, 4));
    await expect(badge(page)).toBeVisible();
    await expect(moves(page).locator(`[aria-current] [data-mark="${label}"]`)).toBeVisible();
    await expect(page.getByRole("region", { name: "The move played" }).getByRole("heading")).toHaveText(new RegExp(`${LABEL_TEXT[label].name}$`));
    await expect.poll(async () => (await entrances(page)).length).toBe(a.ply);
    await settled(page);
    expect((await place(page)).inside).toBe(true);
  }
  expect(await entrances(page)).toEqual(analysis.assessments.map((a) => a.label));
});

test("the badge sits on the upper right of the right piece in both orientations", async ({ page }) => {
  await watch(page);
  for (const [name, stops] of [["corners", { 1: "a8", 3: "h8", 5: "h1", 7: "a1" }], ["special", { 2: "d6", 4: "a8" }], ["labels", { 11: "g1", 16: "c8" }]] as const) {
    await openFixture(page, name);
    for (const [ply, square] of Object.entries(stops)) {
      await moves(page).getByRole("button").nth(Number(ply) - 1).click();
      await expect(badge(page)).toHaveAttribute("data-at", square);
      const played = Object.keys(stops).indexOf(ply) + 1;
      await expect.poll(async () => (await entrances(page)).length).toBe(played);
      await settled(page);
      for (const flipped of [false, true]) {
        const p = await place(page);
        expect(p.inside, `${square} ${flipped}`).toBe(true);
        expect(p.x).toBeCloseTo(0.82, 1);
        expect(p.y).toBeCloseTo(0.18, 1);
        expect(p.size / p.square).toBeCloseTo(0.34, 2);
        await page.getByRole("button", { name: "Flip board" }).click();
      }
      expect((await entrances(page)).length, "flipping never replays").toBe(played);
    }
  }
});

test("a new move cancels the flight at once, and nothing is left behind", async ({ page }) => {
  await watch(page);
  await openFixture(page, "labels", "&ply=6");
  await next(page).click();
  await expect.poll(() => entrances(page)).toEqual(["brilliant"]);
  await page.keyboard.press("ArrowRight");
  await expect(badge(page)).toHaveCount(1);
  await expect(badge(page)).toHaveAttribute("data-badge", "inaccuracy");
  expect(await page.evaluate(() => (window as unknown as { cancelled: number }).cancelled)).toBe(1);
  // Six quick steps: the board is never behind and only one badge remains.
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
  await expect(moves(page).locator("[aria-current]")).toHaveText(/e5/);
  await expect(page.locator("[data-badge]")).toHaveCount(1);
  await expect(badge(page)).toHaveAttribute("data-badge", labelled("labels").analysis.assessments[1].label!);
});

test("scrubbing, going back, resizing, rerendering and reopening show the badge without an entrance", async ({ page }) => {
  await watch(page);
  await openFixture(page, "labels", "&ply=8");
  await expect(badge(page)).toHaveAttribute("data-badge", "inaccuracy");
  await page.keyboard.press("ArrowLeft");
  await expect(badge(page)).toHaveAttribute("data-badge", "brilliant");
  await expect(badge(page)).toBeVisible();
  await page.keyboard.down("ArrowLeft");
  await page.keyboard.down("ArrowLeft");
  await page.keyboard.up("ArrowLeft");
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", repeat: true, bubbles: true }));
  });
  await expect(badge(page)).toHaveAttribute("data-badge", "mistake");
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.getByRole("tab", { name: "Moments" }).click();
  await page.getByRole("tab", { name: "Moves" }).click();
  expect((await place(page)).inside).toBe(true);
  expect(await entrances(page)).toEqual([]);
  await page.getByRole("button", { name: "Play the Mistake badge again" }).click();
  await expect.poll(() => entrances(page)).toEqual(["mistake"]);
});

test("nothing is given away at the start, in side lines or while retrying", async ({ page }) => {
  await openFixture(page, "labels", "&ply=9");
  await expect(badge(page)).toHaveAttribute("data-badge", "mistake");
  await page.getByLabel("Type a move").fill("Qe7");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("You are exploring a side line")).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(badge(page)).toHaveAttribute("data-badge", "mistake");
  const url = page.url();
  await page.keyboard.press("Home");
  await expect(badge(page)).toHaveCount(0);
  await page.goto(url.replace("/analyzer?", "/training/retry?"));
  await expect(page.getByRole("heading", { name: /You are White/ })).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  await expect(page.locator("[data-mark]")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/Mistake|Nxe5/);
});

test.describe("reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("the final state is there immediately, piece included", async ({ page }) => {
    await watch(page);
    await openFixture(page, "labels", "&ply=6");
    await next(page).click();
    await expect(badge(page)).toHaveAttribute("data-badge", "brilliant");
    await expect(badge(page)).toBeVisible();
    await page.waitForTimeout(250);
    expect(await entrances(page)).toEqual([]);
  });
});

for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1366, 768], [1440, 900]]) {
  test(`stepping moves nothing but the board at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openFixture(page, "labels");
    const board = page.getByRole("group", { name: "Fixture White against Fixture Black" });
    const before = await board.boundingBox();
    const controls = await next(page).boundingBox();
    expect(controls!.y + controls!.height).toBeLessThanOrEqual(height);
    for (let i = 0; i < 10; i++) {
      await next(page).click();
      expect(await board.boundingBox()).toEqual(before);
      expect((await place(page)).inside).toBe(true);
    }
    const { size } = await page.evaluate(() => ({ size: document.querySelector<HTMLElement>("[data-badge]")!.offsetWidth }));
    expect(size).toBeGreaterThanOrEqual(16);
    expect(size).toBeLessThanOrEqual(32);
    if (width < 1024) {
      const tabs = page.getByRole("tab", { name: "Insight" });
      await tabs.scrollIntoViewIfNeeded();
      const at = await page.evaluate(() => window.scrollY);
      for (const name of ["Insight", "Graph", "Game", "Moves"]) await page.getByRole("tab", { name }).click();
      expect(await page.evaluate(() => window.scrollY)).toBe(at);
    }
  });
}
