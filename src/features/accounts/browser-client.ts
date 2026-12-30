import { createBrowserClient } from "@supabase/ssr";
import { cloudEnabled, publicEnv } from "@/config/env";

/** Null in guest-only deployments. The library keeps one instance per page. */
export const browserClient = () => (cloudEnabled ? createBrowserClient(publicEnv.supabaseUrl!, publicEnv.supabaseKey!) : null);
