import type { Page } from "@playwright/test";
import { ARRIVE, FLIGHT_MS, TOUCH_MS } from "../../src/components/flight";
import catalogue from "../../src/config/sounds.json" with { type: "json" };
import { FOOLS_MATE } from "../fixtures/games";
import { heard, listen, take } from "./listen";
import { openFixture } from "./seed";
import { expect, moves, paste, test } from "./support";

const next = (page: Page) => page.getByRole("button", { name: "Next move" });
/** All files are decoded before the first click, so the first move is never silent. */
const loaded = (page: Page) => page.waitForLoadState("networkidle");

test("each move is heard once: the piece, then its quality @core", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels");
  test.skip(!(await page.evaluate(() => "AudioContext" in window)), "Playwright's WebKit for Windows is built without Web Audio");
  await loaded(page);
  expect(await heard(page)).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { contexts: number }).contexts), "no audio before the first click").toBe(0);
  const expected = [["move", "book"], ["move"], ["move"], ["move", "excellent"], ["move", "best"], ["move", "great"], ["capture", "brilliant"], ["capture", "inaccuracy"], ["capture", "mistake"], ["move", "blunder"], ["castle", "best"]];
  for (const sounds of expected) {
    await next(page).click();
    expect(await take(page)).toEqual(sounds);
  }
  expect(await page.evaluate(() => (window as unknown as { contexts: number }).contexts)).toBe(1);
});

test("the Brilliant landing is heard when it is seen", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels", "&ply=6");
  await loaded(page);
  const offsets: { sound: number; piece: number }[] = [];
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(i ? 5200 : 0);
    await next(page).click();
    const flight = await page.waitForFunction(() => {
      const a = document.querySelector("[data-badge=brilliant]")?.getAnimations()[0];
      return a?.startTime ? { start: Number(a.startTime) } : null;
    }, undefined, { polling: "raf" });
    const { start } = (await flight.jsonValue())!;
    const list = await heard(page);
    const brilliant = list.findLast((h) => h.sound === "brilliant")!;
    const capture = list.findLast((h) => h.sound === "capture")!;
    offsets.push({ sound: brilliant.at + catalogue.sounds.brilliant.impact + brilliant.lag - (start + FLIGHT_MS * ARRIVE), piece: capture.at + capture.lag - (capture.asked + TOUCH_MS) });
    await page.keyboard.press("ArrowLeft");
  }
  test.info().annotations.push({ type: "sync", description: JSON.stringify(offsets) });
  console.log("sound minus picture in milliseconds, badge then piece:", offsets.map((o) => `${o.sound.toFixed(1)} ${o.piece.toFixed(1)}`).join(", "));
  // Closer than about 45 ms is felt as one event. The middle of three, because a busy machine can draw one frame late.
  const [, middle] = offsets.map((o) => Math.abs(o.sound)).sort((a, b) => a - b);
  expect(middle).toBeLessThan(process.env.CI ? 100 : 45);
});

test("quick navigation cancels, a held key is silent, and praise is not repeated", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels", "&ply=4");
  await loaded(page);
  // Pressed from inside the page, so a slow test machine cannot turn quick steps into slow ones.
  await page.evaluate(async () => {
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    }
  });
  await page.waitForTimeout(900);
  // Every mark on the way was ended by the next step. Only the last one was allowed to finish.
  const finished = (await heard(page)).filter((h) => !h.cut).map((h) => h.sound);
  expect(finished.filter((s) => !["move", "capture"].includes(s))).toEqual(["mistake"]);
  await take(page, 0);
  await page.keyboard.press("ArrowLeft");
  expect(await take(page)).toEqual(["putBack"]);
  await page.keyboard.press("ArrowRight");
  expect(await take(page), "the same praise within five seconds stays out").toEqual(["capture"]);
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", repeat: true, bubbles: true }));
  });
  expect(await take(page)).toEqual([]);
  await page.getByRole("button", { name: "First position" }).click();
  expect(await take(page)).toEqual(["start"]);
});

test("rerenders, resizing, flipping, reloading and the engine make no sound", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels", "&ply=7");
  await loaded(page);
  await page.getByRole("button", { name: "Flip board" }).click();
  await page.setViewportSize({ width: 900, height: 800 });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole("tab", { name: "Moments" }).click();
  await page.getByRole("button", { name: "Look deeper" }).click();
  expect(await take(page, 1500)).toEqual([]);
  await page.reload();
  await loaded(page);
  await page.mouse.click(5, 400);
  expect(await take(page)).toEqual([]);
});

test("dragging returns, refuses and lands", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels");
  await loaded(page);
  const drag = async (from: string, to: string) => {
    const center = async (s: string) => {
      const b = (await page.locator(`[data-square="${s}"]`).boundingBox())!;
      return [b.x + b.width / 2, b.y + b.height / 2] as const;
    };
    await page.mouse.move(...(await center(from)));
    await page.mouse.down();
    await page.mouse.move(...(await center(to)), { steps: 10 });
    await page.mouse.up();
  };
  await drag("e2", "e5");
  expect(await take(page)).toEqual(["illegal"]);
  await drag("e2", "e2");
  const b = (await page.locator('[data-square="e2"]').boundingBox())!;
  await page.mouse.move(b.x + 20, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 34, b.y + 34, { steps: 4 });
  await page.mouse.up();
  expect(await take(page)).toEqual(["putBack"]);
  await drag("e2", "e4");
  expect(await take(page)).toEqual(["move", "book"]);
});

test("the end of a game is told from the player's side", async ({ page }) => {
  await listen(page);
  await paste(page, FOOLS_MATE);
  await expect(moves(page)).toBeVisible();
  await loaded(page);
  await page.getByRole("button", { name: "Last position" }).click();
  expect(await take(page, 1800)).toEqual(expect.arrayContaining(["mate"]));
  await page.getByLabel("Which side were you?").selectOption("b");
  await page.getByRole("button", { name: "First position" }).click();
  await take(page, 5200);
  await page.getByRole("button", { name: "Last position" }).click();
  expect(await take(page, 1800)).toEqual(["mate", "victory"]);
});

test("the game plays itself and stops when touched", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels");
  await loaded(page);
  await page.getByRole("button", { name: "Play the game" }).click();
  await expect(moves(page).locator("[aria-current]")).toHaveText(/Nf3/, { timeout: 5000 });
  await page.getByRole("button", { name: "Previous move" }).click();
  await expect(page.getByRole("button", { name: "Play the game" })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(moves(page).locator("[aria-current]")).toHaveText(/e5/);
});

test("training stays silent about the answer until a move is played", async ({ page }) => {
  await listen(page);
  await openFixture(page, "labels", "&ply=9");
  await page.goto(page.url().replace("/analyzer?", "/training/retry?"));
  await expect(page.getByRole("heading", { name: /You are White/ })).toBeVisible();
  await loaded(page);
  await page.getByRole("button", { name: "Hint" }).click();
  expect(await take(page)).toEqual(["hint"]);
  await page.getByLabel("Type a move").fill("a3");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText(/a3 is legal, but|a3 is right/)).toBeVisible({ timeout: 25_000 });
  const verdict = await take(page);
  expect(verdict.includes("incorrect") ? ["incorrect"] : ["move", "retry"]).toEqual(verdict);
});

test("sound settings: every preview, volumes, mute and defaults survive a reload", async ({ page }) => {
  await listen(page, false);
  await page.goto("/settings");
  await expect(page.getByLabel("Master volume")).toHaveValue("65");
  for (const name of [/^Move classifications/, /^Game results/]) {
    await expect(page.getByRole("checkbox", { name })).not.toBeChecked();
    await page.getByRole("checkbox", { name }).check();
  }
  for (const summary of await page.getByText("Hear each one").all()) await summary.click();
  const names = page.locator("details button");
  await expect(names).toHaveCount(Object.keys(catalogue.sounds).length);
  for (const button of await names.all()) {
    await button.click();
    await expect.poll(async () => (await heard(page)).length).toBeGreaterThan(0);
    await page.evaluate(() => (window as unknown as { all: string[]; heard: { sound: string }[] }).heard.splice(0).forEach((h) => ((window as unknown as { all: string[] }).all ??= []).push(h.sound)));
  }
  expect((await page.evaluate(() => (window as unknown as { all: string[] }).all)).sort()).toEqual(Object.keys(catalogue.sounds).sort());

  await page.getByLabel("Chess pieces volume").fill("40");
  await page.getByRole("checkbox", { name: /^Training/ }).uncheck();
  await page.reload();
  await expect(page.getByLabel("Chess pieces volume")).toHaveValue("40");
  await expect(page.getByRole("checkbox", { name: /^Training/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Restore defaults" }).click();
  await expect(page.getByLabel("Chess pieces volume")).toHaveValue("85");
  await expect(page.getByRole("checkbox", { name: /^Move classifications/ })).not.toBeChecked();

  await openFixture(page, "labels");
  await page.getByRole("button", { name: "Mute sounds" }).click();
  await next(page).click();
  expect(await take(page)).toEqual([]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Turn sounds on" })).toBeVisible();
  await page.getByRole("button", { name: "Turn sounds on" }).click();
  await loaded(page);
  await next(page).click();
  expect(await take(page), "only the piece, as long as nobody asks for more").toEqual(["move"]);
});

test("without any settings a whole game is nothing but wood", async ({ page }) => {
  await listen(page, false);
  await openFixture(page, "labels", "&ply=6");
  await loaded(page);
  await next(page).click();
  expect(await take(page)).toEqual(["capture"]);
  await next(page).click();
  expect(await take(page)).toEqual(["capture"]);
  await page.getByRole("button", { name: "Last position" }).click();
  expect(await take(page, 1500)).toEqual(["castle"]);
});

test("a browser that cannot decode or open audio still plays the game @core", async ({ page }) => {
  await page.addInitScript(() => {
    window.AudioContext = class {
      constructor() {
        throw new Error("no device");
      }
    } as unknown as typeof AudioContext;
  });
  await openFixture(page, "labels");
  await next(page).click();
  await expect(page.locator("[data-badge=book]")).toBeVisible();
});
