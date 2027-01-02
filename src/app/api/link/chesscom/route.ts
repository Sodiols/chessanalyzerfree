import { z } from "@/config/zod";
import { cloudEnabled } from "@/config/env";
import { serverEnv } from "@/config/server-env";
import { currentUserId, sameOrigin } from "@/features/accounts/server/client";
import { markVerified, profileCode } from "@/features/accounts/server/verified";
import { chessComUsername, ImportError } from "@/features/imports/contract";
import { chessComProfile } from "@/features/imports/server/chesscom";
import { limitVisitor } from "@/features/imports/server/gate";

const body = z.object({ username: chessComUsername });

/** Gives out the code for a name and looks for it in that player's public profile, in one request. Safe to repeat. */
export async function POST(request: Request) {
  const answer = (value: object, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } });
  if (!cloudEnabled || !serverEnv.supabaseSecretKey) return answer({ error: "Chess.com verification is not set up here." }, 404);
  if (!sameOrigin(request)) return answer({ error: "This only works from the app itself." }, 403);
  const userId = await currentUserId();
  if (!userId) return answer({ error: "Sign in first. A verified name belongs to an account." }, 401);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer({ error: "That is not a Chess.com username." }, 400);
  const { username } = parsed.data;
  try {
    await limitVisitor(request);
    const code = profileCode(userId, username);
    const profile = await chessComProfile(username);
    if (![profile.location, profile.name].some((field) => field?.toLowerCase().includes(code))) return answer({ code, verified: false });
    if (!(await markVerified(userId, "chesscom", username))) return answer({ error: "The code was found, but the result could not be saved. Try again in a moment." }, 503);
    return answer({ code, verified: true });
  } catch (error) {
    const known = error instanceof ImportError ? error.code : null;
    if (known === "not_found") return answer({ error: `Chess.com has no player called ${username}.` }, 404);
    if (known === "rate_limited") return answer({ error: "That was a lot of requests in a short time. Wait a minute and check again." }, 429);
    return answer({ error: "Chess.com did not answer. Your code stays the same, so try again in a few minutes." }, 503);
  }
}
