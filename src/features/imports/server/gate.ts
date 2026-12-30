import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { publicEnv } from "@/config/env";
import { serverEnv } from "@/config/server-env";
import { ImportError } from "../contract";

export type Provider = "chesscom" | "lichess";
const NAMES: Record<Provider, string> = { chesscom: "Chess.com", lichess: "Lichess" };
export const providerName = (p: Provider) => NAMES[p];

const LEASE_SECONDS = 25;
const WAIT_MS = 12_000;

const tails = new Map<Provider, Promise<unknown>>();
const blockedUntil = new Map<Provider, number>();

const shared = () => (publicEnv.supabaseUrl && serverEnv.supabaseSecretKey ? { url: publicEnv.supabaseUrl, key: serverEnv.supabaseSecretKey } : null);

/** Calls a throttle function that only the server key may execute. Returns undefined when the database cannot be reached. */
async function rpc<T>(name: string, body: object): Promise<T | undefined> {
  const db = shared();
  if (!db) return undefined;
  try {
    const response = await fetch(`${db.url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: db.key, "content-type": "application/json", ...(!db.key.startsWith("sb_") && { authorization: `Bearer ${db.key}` }) },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  } catch (error) {
    // Imports must keep working while the free database is paused, so this instance falls back to its own limits.
    console.warn(`Shared throttle unavailable (${name}): ${error instanceof Error ? error.message : "unknown"}`);
    return undefined;
  }
}

const busy = (provider: Provider, seconds: number) =>
  new ImportError("rate_limited", `${NAMES[provider]} is limiting requests right now. Try again in ${seconds} seconds, or paste the PGN.`, seconds);

/**
 * One request per provider at a time, as both providers ask. In-process ordering always applies. When the server key is
 * configured, a database lease with an expiry extends the same rule across Vercel instances.
 */
export function withProvider<T>(provider: Provider, task: () => Promise<T>): Promise<T> {
  const run = (tails.get(provider) ?? Promise.resolve()).then(async () => {
    const wait = Math.ceil(((blockedUntil.get(provider) ?? 0) - Date.now()) / 1000);
    if (wait > 0) throw busy(provider, wait);
    const holder = randomUUID();
    const deadline = Date.now() + WAIT_MS;
    let leased = false;
    for (;;) {
      const lease = await rpc<{ granted: boolean; retry_after: number }>("acquire_provider_lease", { p_provider: provider, p_holder: holder, p_seconds: LEASE_SECONDS });
      if (!lease) break;
      if (lease.granted) {
        leased = true;
        break;
      }
      if (lease.retry_after > WAIT_MS / 1000 || Date.now() > deadline) throw busy(provider, Math.max(5, lease.retry_after));
      await new Promise((r) => setTimeout(r, 400 + Math.random() * 300));
    }
    try {
      return await task();
    } finally {
      if (leased) await rpc("release_provider_lease", { p_provider: provider, p_holder: holder });
    }
  });
  tails.set(provider, run.catch(() => {}));
  return run;
}

/** After a 429 nothing is sent for at least a minute, longer if the provider asks for it. */
export async function blockProvider(provider: Provider, retryAfter: string | null): Promise<ImportError> {
  const asked = Number(retryAfter);
  const asDate = retryAfter && Number.isNaN(asked) ? Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000) : asked;
  const seconds = Math.min(3600, Math.max(60, Number.isFinite(asDate) ? asDate : 0));
  blockedUntil.set(provider, Date.now() + seconds * 1000);
  await rpc("block_provider", { p_provider: provider, p_seconds: seconds });
  return busy(provider, seconds);
}

const hits = new Map<string, number[]>();
const LIMIT = 40;
const WINDOW = 60_000;

/** Per-visitor limit. Addresses are hashed before they leave the process and are never logged. */
export async function limitVisitor(request: Request): Promise<void> {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) for (const [key, times] of hits) if (now - times.at(-1)! > WINDOW) hits.delete(key);
  const tooMany = () => new ImportError("rate_limited", "That is a lot of imports in a short time. Wait a minute and try again.", 60);
  if (recent.length > LIMIT) throw tooMany();
  const db = shared();
  if (!db) return;
  const bucket = createHash("sha256").update(`${db.key}|${ip}`).digest("hex").slice(0, 32);
  const allowed = await rpc<boolean>("consume_rate_limit", { p_bucket: bucket, p_limit: LIMIT, p_seconds: WINDOW / 1000 });
  if (allowed === false) throw tooMany();
}

/** Test hook. */
export function resetGate() {
  tails.clear();
  blockedUntil.clear();
  hits.clear();
}
