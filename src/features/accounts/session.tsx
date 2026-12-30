"use client";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { cloudEnabled } from "@/config/env";
import { StoreProvider } from "@/features/storage/provider";

export type Session = { status: "loading" } | { status: "guest" } | { status: "signed-in"; userId: string; email: string };
const Context = createContext<Session>({ status: "guest" });
export const useSession = () => useContext(Context);

/**
 * The signed-in user decides which local database is open. The Supabase client is only downloaded when the
 * deployment has accounts, and a failed or paused database leaves the visitor in guest mode.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: cloudEnabled ? "loading" : "guest" });
  useEffect(() => {
    if (!cloudEnabled) return;
    let stop = () => {};
    let cancelled = false;
    import("./browser-client")
      .then(({ browserClient }) => {
        if (cancelled) return;
        const { data } = browserClient()!.auth.onAuthStateChange((_event, value) => {
          setSession((current) => {
            const next: Session = value?.user ? { status: "signed-in", userId: value.user.id, email: value.user.email ?? "" } : { status: "guest" };
            return JSON.stringify(current) === JSON.stringify(next) ? current : next;
          });
        });
        stop = () => data.subscription.unsubscribe();
      })
      .catch(() => setSession({ status: "guest" }));
    return () => {
      cancelled = true;
      stop();
    };
  }, []);
  const identity = useMemo(() => (session.status === "signed-in" ? `user-${session.userId}` : session.status), [session]);
  return (
    <Context value={session}>
      {identity === "loading" ? children : <StoreProvider identity={identity}>{children}</StoreProvider>}
    </Context>
  );
}
