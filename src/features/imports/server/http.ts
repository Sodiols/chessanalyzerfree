import "server-only";
import { serverEnv } from "@/config/server-env";
import { site } from "@/config/site";
import { ImportError } from "../contract";
import { blockProvider, providerName, withProvider, type Provider } from "./gate";

const HOSTS: Record<Provider, string> = { chesscom: "https://api.chess.com", lichess: "https://lichess.org" };
const TIMEOUT = 20_000;

type Reply = { status: 200; text: string; etag: string | null } | { status: 304 };
type Options = { accept: string; maxBytes: number; etag?: string; notFound: string };

/** `path` must be assembled from validated identifiers. The host is fixed and redirects are refused. */
export function fetchProvider(provider: Provider, path: string, options: Options): Promise<Reply> {
  const url = new URL(path, HOSTS[provider]);
  if (url.origin !== HOSTS[provider]) throw new ImportError("invalid", "That address is not allowed.");
  return withProvider(provider, async () => {
    const name = providerName(provider);
    let response: Response;
    try {
      response = await fetch(url, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT),
        headers: {
          accept: options.accept,
          "user-agent": `${site.name.replace(/\s+/g, "")}/0.1${serverEnv.providerContact ? ` (${serverEnv.providerContact})` : ""}`,
          ...(options.etag && { "if-none-match": options.etag }),
        },
      });
    } catch {
      throw new ImportError("unavailable", `${name} did not answer in time. Try again, or paste the PGN.`);
    }
    if (response.status === 304) return { status: 304 };
    if (response.status === 429) throw await blockProvider(provider, response.headers.get("retry-after"));
    if (response.status === 404 || response.status === 410) throw new ImportError("not_found", options.notFound);
    if (response.status === 401 || response.status === 403) {
      throw new ImportError("blocked", `${name} refused this request, so the game cannot be loaded from here. Download the PGN from ${name} and add it instead.`);
    }
    if (!response.ok) throw new ImportError("unavailable", `${name} is having trouble (${response.status}). Try again later, or paste the PGN.`);
    try {
      return { status: 200, text: await readBounded(response, options.maxBytes), etag: response.headers.get("etag") };
    } catch (error) {
      if (error instanceof ImportError) throw error;
      throw new ImportError("unavailable", `The connection to ${name} was interrupted. Try again.`);
    }
  });
}

async function readBounded(response: Response, maxBytes: number): Promise<string> {
  const tooLarge = () => new ImportError("too_large", "The provider returned more data than expected. Choose a smaller range, or paste the PGN.");
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

type Entry<T> = { value: Promise<T>; expires: number };

/** Small in-memory cache for public data. Concurrent identical requests share one upstream call. Failures are not kept. */
export function memo<T>(max: number, ttl: number) {
  const entries = new Map<string, Entry<T>>();
  return (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = entries.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    const entry: Entry<T> = { value: load(), expires: Date.now() + ttl };
    entries.delete(key);
    entries.set(key, entry);
    entry.value.catch(() => entries.get(key) === entry && entries.delete(key));
    if (entries.size > max) entries.delete(entries.keys().next().value!);
    return entry.value;
  };
}
