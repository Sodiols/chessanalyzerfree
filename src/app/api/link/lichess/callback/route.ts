import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/config/env";
import { serverEnv } from "@/config/server-env";
import { currentUserId } from "@/features/accounts/server/client";
import { markVerified } from "@/features/accounts/server/verified";
import { confirmUsername, LINK_COOKIE, linkCookie, redirectUri, sameToken } from "@/features/accounts/server/lichess-oauth";

export async function GET(request: NextRequest) {
  const done = (result: "verified" | "failed") => NextResponse.redirect(new URL(`/settings?lichess=${result}`, publicEnv.siteUrl ?? request.nextUrl.origin), { status: 303, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  const jar = await cookies();
  const raw = jar.get(LINK_COOKIE)?.value;
  jar.delete({ name: LINK_COOKIE, path: "/api/link/lichess" });
  const [code, state] = [request.nextUrl.searchParams.get("code"), request.nextUrl.searchParams.get("state")];
  const { lichessClientId, supabaseSecretKey } = serverEnv;
  if (!raw || !code || !state || !lichessClientId || !supabaseSecretKey) return done("failed");
  try {
    const saved = linkCookie.parse(JSON.parse(raw));
    // The same signed-in person must start and finish.
    if (!sameToken(saved.state, state) || (await currentUserId()) !== saved.userId) return done("failed");
    const username = await confirmUsername(code, saved.verifier, lichessClientId, redirectUri(request));
    if (!username) return done("failed");
    return done((await markVerified(saved.userId, "lichess", username)) ? "verified" : "failed");
  } catch {
    return done("failed");
  }
}
