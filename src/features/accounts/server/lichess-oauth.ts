import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "@/config/zod";
import { publicEnv } from "@/config/env";

export const LINK_COOKIE = "lichess-link";
export const randomToken = () => randomBytes(32).toString("base64url");
export const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
export const redirectUri = (request: Request) => `${publicEnv.siteUrl ?? new URL(request.url).origin}/api/link/lichess/callback`;

export const linkCookie = z.object({ state: z.string(), verifier: z.string(), userId: z.uuid() });

export function sameToken(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Exchanges the code, reads the username, then revokes the token. It never leaves this function. */
export async function confirmUsername(code: string, verifier: string, clientId: string, redirect: string): Promise<string | null> {
  const call = (path: string, init: RequestInit) => fetch(`https://lichess.org${path}`, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const response = await call("/api/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect, client_id: clientId }),
  });
  if (!response.ok) return null;
  const token = z.object({ access_token: z.string() }).safeParse(await response.json());
  if (!token.success) return null;
  const authorization = `Bearer ${token.data.access_token}`;
  try {
    const account = await call("/api/account", { headers: { authorization } });
    const parsed = z.object({ username: z.string().regex(/^[A-Za-z0-9_-]{2,30}$/) }).safeParse(account.ok ? await account.json() : null);
    return parsed.success ? parsed.data.username : null;
  } finally {
    await call("/api/token", { method: "DELETE", headers: { authorization } }).catch(() => {});
  }
}
