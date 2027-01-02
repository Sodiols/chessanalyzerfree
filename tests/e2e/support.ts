import { errors, expect, test as base, type Page, type Response } from "@playwright/test";

/**
 * Playwright's Firefox now and then never reports a load event that did happen, and the navigation then times out. Seen in CI and
 * reproduced locally: the event had fired after 565 ms with nothing left to load. A navigation is accepted only when the
 * browser itself recorded a finished load for a document created after it began. A page that really hangs still fails.
 */
function tolerateMissedLoadEvent(page: Page) {
  const guard = <A extends unknown[]>(navigate: (...args: A) => Promise<Response | null>) => async (...args: A) => {
    const startedAt = Date.now();
    try {
      return await navigate(...args);
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
      const state = await Promise.race([
        page.evaluate((since) => {
          const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
          return { url: location.href, ready: document.readyState, startedAfter: Math.round(performance.timeOrigin - since), loadEventEnd: Math.round(entry?.loadEventEnd ?? 0) };
        }, startedAt),
        new Promise<null>((done) => setTimeout(() => done(null), 3000)),
      ]).catch(() => null);
      if (!state || state.startedAfter < -100 || state.loadEventEnd <= 0) {
        error.message += `\nThe page itself reported: ${JSON.stringify(state)}`;
        throw error;
      }
      base.info().annotations.push({ type: "missed load event", description: page.url() });
      return null;
    }
  };
  page.setDefaultNavigationTimeout(15_000);
  page.goto = guard(page.goto.bind(page));
  page.reload = guard(page.reload.bind(page));
}

/**
 * WebKit reports "due to access control checks" as a page error when a page is left while a link preload is arriving. Seen in CI
 * run 52809009371 and reproduced with a proxy that delays preloads: 32 errors in 10 early departures, none when the page was
 * quiet first. So the tests let it finish. The message itself is not ignored, and would still fail a test.
 */
function leaveQuietly(page: Page) {
  const wait = <A extends unknown[]>(navigate: (...args: A) => Promise<Response | null>) => async (...args: A) => {
    await page.waitForLoadState("networkidle");
    return navigate(...args);
  };
  page.goto = wait(page.goto.bind(page));
  page.reload = wait(page.reload.bind(page));
}

/** Every test also fails on page errors, blocked content and unexpected console errors. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page, browserName }, use) => {
      if (browserName === "firefox") tolerateMissedLoadEvent(page);
      if (browserName === "webkit") leaveQuietly(page);
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error" && !/Failed to load resource|net::ERR|NetworkError/.test(m.text())) problems.push(m.text());
      });
      // A newly opened game waits behind its first analysis. Tests go to the board, like someone who presses the button.
      await page.addLocatorHandler(page.getByRole("button", { name: "Quick analyze" }), (button) => button.click({ timeout: 1000 }).catch(() => {}), { noWaitAfter: true });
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
/** Past the front screen, where the keyboard reaches the board. */
export const atBoard = (page: Page) => expect(page.getByRole("button", { name: "Cancel" }).or(page.getByText(/^Analysis complete/)).first()).toBeVisible();
/** The analysis starts by itself. Firefox is several times slower here, so short games can take over a minute. */
export async function analyze(page: Page) {
  test.slow();
  await expect(page.getByText(/^Analysis complete/)).toBeVisible({ timeout: 150_000 });
}
export const bar = (page: Page) => page.getByRole("img", { name: /^Evaluation:/ });
export const moves = (page: Page) => page.getByRole("list", { name: "Moves" });
export const position = (page: Page) => page.getByText(/^(White|Black) to move/);

export const MISSED = `[White "Me"]\n[Black "Them"]\n[Result "0-1"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Nc3 Nxh5 0-1`;
