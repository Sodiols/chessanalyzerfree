import type { Page } from "@playwright/test";
import { labelled, type FixtureName } from "../fixtures/labels";

/** Puts a labelled fixture straight into the guest library and opens it. */
export async function openFixture(page: Page, name: FixtureName, query = "", profile: "standard" | "quick" = "standard") {
  const rows = labelled(name);
  rows.analysis.profile = profile;
  // The app creates its own database, so the fixture always meets the real schema.
  await page.goto("/analyzer");
  await page.getByLabel("Game link or PGN").waitFor();
  await page.getByRole("button", { name: "Open game" }).and(page.locator(":enabled")).waitFor();
  await page.evaluate(
    ({ game, analysis }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("chess-analysis:guest");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(["games", "analyses"], "readwrite");
          tx.objectStore("games").put(game);
          tx.objectStore("analyses").put(analysis);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    rows,
  );
  await page.goto(`/analyzer?game=${encodeURIComponent(rows.game.id)}${query}`);
  await page.locator("[data-square]").first().waitFor();
  if (profile === "standard") await page.getByText(/Analysis complete/).or(page.getByRole("tab", { name: "Game" })).first().waitFor();
  return rows.game;
}
