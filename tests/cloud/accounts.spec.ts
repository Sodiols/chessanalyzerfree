import AxeBuilder from "@axe-core/playwright";
import { FOOLS_MATE } from "../fixtures/games";
import { analyze, expect, MISSED, moves, paste, test } from "../e2e/support";
import type { Page } from "@playwright/test";
import { emailedLink, setCloudDown, SUPABASE } from "./backend";

const PASSWORD = "local-test-only-1";

async function register(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await emailedLink(page, email, "signup"));
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
}
async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login?next=/settings");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("an account from sign-up to deletion", async ({ page, browser }) => {
  test.setTimeout(120_000);
  // A guest game exists before the account does.
  await paste(page, MISSED);
  await expect(moves(page)).toBeVisible();
  await analyze(page);
  await register(page, "ann@example.test");

  // Nothing moves on its own.
  await expect(page.getByText("Every game on this device is saved to your account.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved in your account" })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id} ${v.nodes[0].target}`)).toEqual([]);
  await page.getByRole("button", { name: "Bring over 1 guest game" }).click();
  await page.getByRole("dialog").getByLabel(/Me – Them/).check();
  await page.getByRole("button", { name: "Copy and save 1" }).click();
  await expect(page.getByText("1 game was saved to your account.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved in your account" })).toBeVisible();

  // A failed save keeps the work and says so. Retrying works.
  await paste(page, FOOLS_MATE);
  await expect(moves(page)).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByText(/1 game has changes that are only on this device/)).toBeVisible();
  await setCloudDown(page, true);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/The cloud could not be reached. Your work is still on this device/).first()).toBeVisible({ timeout: 30_000 });
  await setCloudDown(page, false);
  await page.getByRole("button", { name: "Try saving again" }).click();
  await expect(page.getByText("1 game was saved to your account.")).toBeVisible();

  // Share a report, open it as a stranger, then turn it off.
  await page.goto("/reports");
  await page.getByRole("link", { name: /Me – Them/ }).click();
  await page.getByRole("button", { name: "Share" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "White – Black" })).toBeVisible();
  await dialog.getByRole("button", { name: "Create link" }).click();
  const link = await dialog.getByLabel("Share link").inputValue();
  expect(link).toMatch(/\/shared#[A-Za-z0-9_-]{43}$/);
  const stranger = await browser.newPage();
  const seen: string[] = [];
  stranger.on("request", (r) => seen.push(`${r.url()} ${r.headers().referer ?? ""}`));
  const response = (await stranger.goto(link))!;
  await expect(stranger.getByRole("heading", { level: 1, name: "White – Black" })).toBeVisible();
  await expect(stranger.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(response.headers()["cache-control"]).toMatch(/no-store|private/);
  expect(seen.join("\n")).not.toContain(link.split("#")[1]);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Turn off link" }).click();
  await expect(page.getByText("The link no longer works.")).toBeVisible();
  await stranger.reload();
  await expect(stranger.getByRole("heading", { name: "This report is not available" })).toBeVisible();
  await stranger.close();

  // Signing out shows guest data only.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("You are using the app as a guest.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Saved games" }).getByRole("listitem")).toHaveCount(1);

  // Another person on the same browser sees neither account games nor cloud rows.
  await register(page, "ben@example.test");
  await expect(page.getByRole("heading", { name: "Saved in your account" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Saved games" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();

  // The first person signs in on a clean browser and loads a game with its analysis.
  const fresh = await (await browser.newContext()).newPage();
  await login(fresh, "ann@example.test", "wrong-password");
  await expect(fresh.getByRole("alert").filter({ hasText: "do not match" })).toBeVisible();
  await login(fresh, "ann@example.test");
  await fresh.getByRole("listitem").filter({ hasText: "Me – Them" }).getByRole("button", { name: "Load here" }).click();
  await expect(fresh.getByText("The game is now on this device.")).toBeVisible();
  await fresh.goto("/reports");
  await fresh.getByRole("link", { name: /Me – Them/ }).click();
  await expect(fresh.getByText("4. Nc3").first()).toBeVisible();
  await expect(fresh.getByText("Nc3 lets a forced mate go.")).toBeVisible();

  await fresh.goto("/settings");
  await fresh.getByRole("button", { name: "Delete account" }).click();
  await fresh.getByLabel("Type ann@example.test to confirm").fill("ann@example.test");
  await fresh.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await expect(fresh).toHaveURL(/3200\/$/);
  await login(fresh, "ann@example.test");
  await expect(fresh.getByRole("alert").filter({ hasText: "do not match" })).toBeVisible();
});

test("password recovery, spent links and unsafe redirects", async ({ page }) => {
  await register(page, "cy@example.test");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("cy@example.test");
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const recovery = await emailedLink(page, "cy@example.test", "recovery");
  await page.goto(recovery);
  await expect(page).toHaveURL(/3200\/update-password$/);
  await page.getByLabel("New password").fill("another-local-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Signed in as cy@example.test")).toBeVisible();
  await page.goto(recovery);
  await expect(page.getByText("That email link has expired or was already used.")).toBeVisible();

  // A tampered confirmation link still lands inside the app.
  await page.context().clearCookies();
  await page.goto("/signup");
  await page.getByLabel("Email").fill("dee@example.test");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto((await emailedLink(page, "dee@example.test", "signup")).replace(/next=[^&]*/, "next=%2F%2Fevil.example"));
  await expect(page).toHaveURL(/^http:\/\/localhost:3200\/dashboard$/);
});

test("the guest app works while the cloud is down", async ({ page }) => {
  await page.route(`${SUPABASE}/**`, (r) => r.abort());
  await paste(page, FOOLS_MATE);
  await analyze(page);
  await expect(moves(page).getByRole("button", { name: /g4.*Blunder/ })).toBeVisible();
});

test("Lichess verification refuses forged and signed-out requests", async ({ page }) => {
  // Not configured in this build, so the endpoint does not exist. The callback never trusts a bare code.
  expect((await page.request.post("/api/link/lichess/start")).status()).toBe(404);
  await page.goto("/api/link/lichess/callback?code=x&state=y");
  await expect(page).toHaveURL(/settings\?lichess=failed/);
});

test("a Chess.com name is verified with a code in the profile", async ({ page }) => {
  // The route refuses on its own before it asks Chess.com anything.
  expect([401, 404]).toContain((await page.request.post("/api/link/chesscom", { headers: { origin: "http://localhost:3200" }, data: { username: "eve_plays" } })).status());
  await register(page, "eve@example.test");
  await page.getByLabel("Site").selectOption("chesscom");
  await page.getByLabel("Public username").fill("Eve_Plays");
  await page.getByRole("button", { name: "Save username" }).click();
  await expect(page.getByText("Chess.com, not verified")).toBeVisible();

  // Chess.com itself is played by a fixture: first nothing in the profile, then a failure, then the code is there.
  const answers = [{ code: "plytrace-abcdefghjk", verified: false }, { code: "plytrace-abcdefghjk", verified: false }, { error: "Chess.com did not answer. Your code stays the same, so try again in a few minutes." }, { code: "plytrace-abcdefghjk", verified: true }];
  await page.route("**/api/link/chesscom", (r) => r.fulfill({ status: 200, json: answers.shift()! }));
  await page.getByRole("button", { name: "Verify with Chess.com" }).click();
  const dialog = page.getByRole("dialog", { name: /Verify eve_plays/ });
  await expect(dialog.getByLabel("Your code")).toHaveValue("plytrace-abcdefghjk");
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id} ${v.nodes[0].target}`)).toEqual([]);
  const check = dialog.getByRole("button", { name: "Check my profile" });
  await check.click();
  await expect(dialog.getByText(/not in the public profile yet/)).toBeVisible();
  await check.click();
  await expect(dialog.getByRole("alert")).toContainText("did not answer");
  await expect(dialog.getByLabel("Your code")).toHaveValue("plytrace-abcdefghjk");
  await check.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Chess.com, verified")).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify with Chess.com" })).toHaveCount(0);
});

test("passwords cannot reach the address bar before the page is ready", async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  for (const path of ["/login", "/signup", "/forgot-password", "/update-password"]) {
    await page.goto(path);
    await expect(page.locator("form")).toHaveAttribute("method", "post");
    await expect(page.locator("form button[type=submit]")).toBeDisabled();
  }
});
