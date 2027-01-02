"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Loading, Notice, PageHeader } from "@/components/ui/state";
import { Account } from "@/features/accounts/account-panel";
import { useStore } from "@/features/storage/provider";
import { DeviceData } from "./device-data";
import { Sound } from "./sound";
import { Usernames, type CanVerify } from "./usernames";

export function Settings({ canVerify }: { canVerify: CanVerify }) {
  const store = useStore();
  const lichess = useSearchParams().get("lichess");
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(
    lichess === "verified" ? { tone: "info", text: "Your Lichess username is verified." } : lichess === "failed" ? { tone: "error", text: "Lichess verification did not finish. Nothing was changed. You can try again." } : null,
  );
  if (!store) return <Loading />;
  const report = (text: string, tone: "info" | "error" = "info") => setMessage({ text, tone });
  return (
    <>
      <PageHeader title="Settings" />
      <div aria-live="polite">
        {message && (
          <Notice tone={message.tone} className="mb-6">
            {message.text}
          </Notice>
        )}
      </div>
      <div className="divide-y divide-line border-t border-line [&>section]:py-8">
        <Usernames store={store} report={report} canVerify={canVerify} />
        <Account store={store} report={report} />
        <Sound />
        <DeviceData store={store} report={report} />
      </div>
    </>
  );
}
export type Report = (text: string, tone?: "info" | "error") => void;
