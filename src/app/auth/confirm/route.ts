import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safePath } from "@/features/accounts/safe-redirect";
import { serverClient } from "@/features/accounts/server/client";

const TYPES = new Set<string>(["signup", "email", "recovery", "email_change", "invite"]);

/** Completes sign-up, recovery and email changes from the emailed link. */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const next = safePath(query.get("next"));
  const go = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin), { status: 303, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  const client = await serverClient();
  if (!client) return go("/");
  const [hash, type, code] = [query.get("token_hash"), query.get("type"), query.get("code")];
  try {
    const { error } =
      hash && type && TYPES.has(type)
        ? await client.auth.verifyOtp({ token_hash: hash, type: type as EmailOtpType })
        : code
          ? await client.auth.exchangeCodeForSession(code)
          : { error: new Error("missing") };
    if (!error) return go(type === "recovery" ? "/update-password" : next);
  } catch {
    // Reported below in the same way as an expired link.
  }
  return go("/login?problem=link");
}
