import { cookies } from "next/headers";
import { serverEnv } from "@/config/server-env";
import { currentUserId, sameOrigin } from "@/features/accounts/server/client";
import { challengeOf, LINK_COOKIE, randomToken, redirectUri } from "@/features/accounts/server/lichess-oauth";

/** Starts "Verify with Lichess". No scopes are requested: the public username is all that is needed. */
export async function POST(request: Request) {
  const headers = { "cache-control": "no-store" };
  if (!serverEnv.lichessClientId || !serverEnv.supabaseSecretKey) return Response.json({ error: "not_configured" }, { status: 404, headers });
  if (!sameOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403, headers });
  const userId = await currentUserId();
  if (!userId) return Response.json({ error: "signed_out" }, { status: 401, headers });
  const [state, verifier] = [randomToken(), randomToken()];
  (await cookies()).set(LINK_COOKIE, JSON.stringify({ state, verifier, userId }), { httpOnly: true, secure: new URL(request.url).protocol === "https:", sameSite: "lax", path: "/api/link/lichess", maxAge: 600 });
  const url = new URL("https://lichess.org/oauth");
  url.search = new URLSearchParams({ response_type: "code", client_id: serverEnv.lichessClientId, redirect_uri: redirectUri(request), code_challenge_method: "S256", code_challenge: challengeOf(verifier), state }).toString();
  return Response.json({ url: url.toString() }, { headers });
}
