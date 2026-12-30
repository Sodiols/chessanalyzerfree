"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading } from "@/components/ui/state";
import { browserClient } from "@/features/accounts/browser-client";
import { openShare } from "@/features/accounts/cloud";
import { ReportView } from "@/features/reports/report-view";
import type { Snapshot } from "@/features/reports/snapshot";
import { messageOf } from "@/lib/utils";

type State = { name: "loading" } | { name: "missing" } | { name: "failed"; message: string } | { name: "open"; snapshot: Snapshot };

export function SharedReport() {
  const [state, setState] = useState<State>({ name: "loading" });
  useEffect(() => {
    let current = true;
    const load = () =>
      openShare(browserClient()!, window.location.hash.slice(1))
        .then((snapshot) => current && setState(snapshot ? { name: "open", snapshot } : { name: "missing" }))
        .catch((e) => current && setState({ name: "failed", message: messageOf(e) }));
    void load();
    window.addEventListener("hashchange", load);
    return () => {
      current = false;
      window.removeEventListener("hashchange", load);
    };
  }, []);
  const action = (
    <Button asChild>
      <Link href="/analyzer">Analyze a game of your own</Link>
    </Button>
  );
  if (state.name === "loading") return <Loading>Opening the report…</Loading>;
  if (state.name === "missing") {
    return (
      <EmptyState title="This report is not available" action={action}>
        The link may be incomplete, may have expired, or was turned off by the person who shared it.
      </EmptyState>
    );
  }
  if (state.name === "failed") {
    return (
      <EmptyState title="The report could not be loaded" action={action}>
        The sharing service did not answer. Reload the page in a moment.
      </EmptyState>
    );
  }
  return (
    <div className="pt-8">
      <ReportView snapshot={state.snapshot} />
    </div>
  );
}
