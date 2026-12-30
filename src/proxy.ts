import { NextResponse, type NextRequest } from "next/server";
import { cloudEnabled, publicEnv } from "@/config/env";
import { refreshSession } from "@/features/accounts/server/refresh-session";

function policy(nonce: string): string {
  const dev = process.env.NODE_ENV === "development";
  const cloud = publicEnv.supabaseUrl ? ` ${new URL(publicEnv.supabaseUrl).origin}` : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    // Board squares and charts are positioned with style attributes, which nonces cannot cover.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${cloud}${dev ? " ws:" : ""}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = policy(nonce);
  request.headers.set("x-nonce", nonce);
  request.headers.set("content-security-policy", csp);
  const response = cloudEnabled ? await refreshSession(request) : NextResponse.next({ request: { headers: request.headers } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  // Static files, engine assets and public provider imports need neither a page policy nor a session.
  matcher: ["/((?!_next/static|_next/image|engine/|api/import/|favicon.ico|icon.svg|robots.txt|sitemap.xml|.*\\.(?:png|svg|woff2|flac)$).*)"],
};
