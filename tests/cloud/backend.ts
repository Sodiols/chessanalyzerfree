import type { Page } from "@playwright/test";

/** The same browser tests run against the stand-in on a developer machine and against `supabase start` in CI. */
const REAL = process.env.SUPABASE_STACK === "1";
export const SUPABASE = REAL ? process.env.NEXT_PUBLIC_SUPABASE_URL! : "http://127.0.0.1:54399";

/** The link a person would click. With the real stack it is read from the captured email. */
export async function emailedLink(page: Page, email: string, type: "signup" | "recovery"): Promise<string> {
  if (!REAL) {
    const { token_hash } = (await (await page.request.get(`${SUPABASE}/test/link`)).json()) as { token_hash: string };
    return `/auth/confirm?next=${encodeURIComponent(type === "signup" ? "/settings" : "/update-password")}&token_hash=${token_hash}&type=${type}`;
  }
  const mail = process.env.STACK_MAILPIT_URL!;
  for (let i = 0; i < 40; i++) {
    const { messages } = (await (await page.request.get(`${mail}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const { HTML } = (await (await page.request.get(`${mail}/api/v1/message/${messages[0].ID}`)).json()) as { HTML: string };
      // Read once, so the next call waits for the next email.
      await page.request.delete(`${mail}/api/v1/messages`, { data: { IDs: [messages[0].ID] } });
      const link = /href="([^"]+)"/.exec(HTML)?.[1].replaceAll("&amp;", "&");
      if (!link) throw new Error("The email has no link");
      return link;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`No email arrived for ${type}`);
}

export async function setCloudDown(page: Page, down: boolean) {
  if (down) await page.route(`${SUPABASE}/rest/**`, (r) => r.abort());
  else await page.unroute(`${SUPABASE}/rest/**`);
}
