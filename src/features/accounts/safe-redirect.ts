/** Only paths inside this app. Anything that a browser could read as another host becomes the fallback. */
export function safePath(value: string | null | undefined, fallback = "/dashboard"): string {
  if (!value || !/^\/(?![/\\])[^\\\s]*$/.test(value) || value.length > 500) return fallback;
  const url = new URL(value, "http://internal.invalid");
  return url.origin === "http://internal.invalid" ? url.pathname + url.search + url.hash : fallback;
}
