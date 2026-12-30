import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cloudEnabled, publicEnv } from "@/config/env";

/** A client for one request, acting as the visitor under row level security. */
export async function serverClient() {
  if (!cloudEnabled) return null;
  const store = await cookies();
  return createServerClient(publicEnv.supabaseUrl!, publicEnv.supabaseKey!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (values) => {
        try {
          for (const { name, value, options } of values) store.set(name, value, options);
        } catch {
          // Server Components cannot write cookies. The proxy refreshes the session instead.
        }
      },
    },
  });
}

/** The verified user ID, from a token whose signature has been checked. Never from the cookie alone. */
export async function currentUserId(): Promise<string | null> {
  const client = await serverClient();
  if (!client) return null;
  const { data } = await client.auth.getClaims();
  return data?.claims?.sub ?? null;
}

/** State-changing requests must come from this site. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !!origin && URL.canParse(origin) && new URL(origin).host === (request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
}
