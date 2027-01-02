import AxeBuilder from "@axe-core/playwright";
import { analyze, expect, MISSED, moves, paste, test } from "./support";

const PAGES = ["/", "/analyzer", "/studio", "/training", "/dashboard", "/openings", "/reports", "/settings", "/method", "/privacy", "/licenses"];

test("every page has a title, one main heading, headers and no accessibility violations", async ({ page }) => {
  const titles = new Set<string>();
  for (const path of PAGES) {
    const response = (await page.goto(path))!;
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-security-policy"], path).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    await expect(page.locator("h1, h2").first(), path).toBeVisible();
    titles.add(await page.title());
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${path} ${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  }
  expect(titles.size).toBe(PAGES.length);
  expect((await page.goto("/nothing-here"))!.status()).toBe(404);
  // Accounts are not configured in this build, so their pages do not exist.
  for (const path of ["/login", "/shared"]) expect((await page.goto(path))!.status(), path).toBe(404);
});

test("the analyzed workspace, report and retry are accessible", async ({ page }) => {
  await paste(page, MISSED);
  await analyze(page);
  await moves(page).getByRole("button", { name: /Nc3/ }).click();
  const check = async () => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
  await check();
  await page.getByRole("tab", { name: "Moments" }).click();
  await check();
  const url = page.url();
  await page.getByRole("link", { name: "Report and export" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Me – Them" })).toBeVisible();
  await check();
  await page.goto(url.replace("/analyzer?", "/training/retry?") + "&ply=7");
  await expect(page.getByRole("heading", { name: /You are White/ })).toBeVisible();
  await check();
});

for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1366, 768], [1440, 900]]) {
  test(`fits ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await paste(page, MISSED);
    await expect(moves(page)).toBeVisible();
    const board = (await page.getByRole("group", { name: "Me against Them" }).boundingBox())!;
    expect(Math.abs(board.width - board.height)).toBeLessThan(4);
    expect(board.y + board.height).toBeLessThanOrEqual(height);
    expect(board.width).toBeGreaterThan(Math.min(width, height) * 0.6);
    for (const path of ["", ...PAGES]) {
      if (path) await page.goto(path);
      await expect(page.locator("h1, h2").first()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    }
  });
}

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("a phone can tap moves, tabs and the menu", async ({ page }) => {
    await paste(page, MISSED);
    await page.locator('[data-square="d2"]').tap();
    await page.locator('[data-square="d4"]').tap();
    await page.getByRole("tab", { name: "Insight" }).tap();
    await expect(page.getByText("You are exploring a side line")).toBeVisible();
    await page.getByRole("button", { name: "Back to the game" }).tap();
    await page.getByRole("tab", { name: "Game" }).tap();
    await expect(page.getByLabel("Which side were you?")).toBeVisible();
    await page.getByRole("button", { name: "Menu" }).tap();
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Settings" }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  });
});

test("settings: save a username, delete one game, then everything", async ({ page }) => {
  await paste(page, MISSED);
  await expect(moves(page)).toBeVisible();
  await page.goto("/settings");
  await page.getByLabel("Public username").fill("not ok!");
  await page.getByRole("button", { name: "Save username" }).click();
  await expect(page.getByText(/Lichess usernames use/)).toBeVisible();
  await page.getByLabel("Public username").fill("Me_too");
  await page.getByRole("button", { name: "Save username" }).click();
  await expect(page.getByText("Lichess, not verified")).toBeVisible();
  await page.getByRole("button", { name: "Delete Me against Them" }).click();
  await page.getByRole("button", { name: "Delete game" }).click();
  await expect(page.getByText("The game was deleted from this device.")).toBeVisible();
  await page.getByRole("button", { name: "Delete everything" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByText("Everything on this device was deleted.")).toBeVisible();
  await expect(page.getByText("Lichess, not verified")).toHaveCount(0);
});
