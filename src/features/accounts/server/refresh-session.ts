import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/config/env";

/** Keeps the session cookie fresh. An unreachable database must not take the guest app down, so failures are ignored here. */
export async function refreshSession(request: NextRequest): Promise<NextResponse> {
  const next = () => NextResponse.next({ request: { headers: request.headers } });
  let response = next();
  if (!request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) return response;
  const supabase = createServerClient(publicEnv.supabaseUrl!, publicEnv.supabaseKey!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (values, headers) => {
        for (const { name, value } of values) request.cookies.set(name, value);
        response = next();
        for (const { name, value, options } of values) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });
  try {
    await supabase.auth.getClaims();
  } catch {
    // Signed-in features report their own errors. Local work continues.
  }
  return response;
}
