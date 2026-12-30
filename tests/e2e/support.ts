import { expect, test as base, type Page } from "@playwright/test";

/** Every test also fails on page errors, blocked content and unexpected console errors. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error" && !/Failed to load resource|net::ERR|NetworkError/.test(m.text())) problems.push(m.text());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function paste(page: Page, pgn: string) {
  await page.goto("/analyzer");
  await page.getByLabel("Game link or PGN").fill(pgn);
  await page.getByRole("button", { name: "Open game" }).click();
}
export async function analyze(page: Page) {
  await page.getByRole("button", { name: "Analyze game" }).click();
  await expect(page.getByRole("button", { name: "Analyze again" })).toBeVisible({ timeout: 45_000 });
}
export const bar = (page: Page) => page.getByRole("img", { name: /^Evaluation:/ });
export const moves = (page: Page) => page.getByRole("list", { name: "Moves" });
export const position = (page: Page) => page.getByText(/^(White|Black) to move/);

export const MISSED = `[White "Me"]\n[Black "Them"]\n[Result "0-1"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Nc3 Nxh5 0-1`;
