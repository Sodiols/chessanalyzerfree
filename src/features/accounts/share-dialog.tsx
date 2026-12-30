"use client";
import { Share2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/state";
import { cloudEnabled } from "@/config/env";
import type { Game } from "@/domain/game";
import type { GameAnalysis } from "@/features/analysis/analyze-game";
import { RedactionFields } from "@/features/reports/export-dialog";
import { ReportView } from "@/features/reports/report-view";
import { makeSnapshot, SHARE_DEFAULT } from "@/features/reports/snapshot";
import { useStore } from "@/features/storage/provider";
import { messageOf } from "@/lib/utils";
import { browserClient } from "./browser-client";
import { createShare, pushGame } from "./cloud";
import { useSession } from "./session";

/** Only offered to signed-in people. The preview is the exact snapshot that will be stored. */
export function ShareButton(props: { game: Game; analysis: GameAnalysis | null; opening: { eco: string; name: string } | null }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  if (!cloudEnabled || session.status !== "signed-in" || !props.analysis) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Share2 aria-hidden /> Share
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Share this report" description="Anyone with the link can read the report below, and nothing else from your account." className="max-w-4xl">
        {open && <ShareForm {...props} />}
      </Dialog>
    </>
  );
}

function ShareForm({ game, analysis, opening }: Parameters<typeof ShareButton>[0]) {
  const store = useStore();
  const [keep, setKeep] = useState(SHARE_DEFAULT);
  const [days, setDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const snapshot = useMemo(() => makeSnapshot(game, analysis, opening, keep), [game, analysis, opening, keep]);

  const create = async () => {
    if (!store) return;
    setBusy(true);
    setError("");
    try {
      const client = browserClient()!;
      await pushGame(client, store, game.id);
      const cloudId = (await store.get("sync", game.id))?.cloudId;
      if (!cloudId) throw new Error("The game could not be saved to your account, so there is nothing to share yet.");
      const expires = days === "never" ? null : new Date(Date.now() + Number(days) * 86_400_000).toISOString();
      const token = await createShare(client, cloudId, snapshot, expires);
      // The token sits after #, which browsers never send to a server or in a referrer.
      setLink(`${window.location.origin}/shared#${token}`);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (link) {
    return (
      <div className="space-y-3">
        <p>The link is ready. It is shown only once, so copy it now. You can turn it off in Settings at any time.</p>
        <input readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} className="h-10 w-full rounded-md border border-line-strong bg-canvas px-3" />
        <Button variant="primary" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setError("Copying was blocked. Select the link and copy it yourself."))}>
          {copied ? "Copied" : "Copy link"}
        </Button>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    );
  }
  return (
    <div className="grid gap-6 md:grid-cols-[15rem_1fr]">
      <div className="space-y-4">
        <RedactionFields value={keep} onChange={setKeep} />
        <Select label="Link stops working" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="7">After 7 days</option>
          <option value="30">After 30 days</option>
          <option value="365">After a year</option>
          <option value="never">When I turn it off</option>
        </Select>
        <p className="text-sm text-soft">The moves themselves can still identify a public game.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <Button variant="primary" disabled={busy} onClick={create}>
          Create link
        </Button>
      </div>
      <div className="max-h-[60dvh] overflow-y-auto rounded-md border border-line p-4" tabIndex={0} role="region" aria-label="Preview of the shared report">
        <ReportView snapshot={snapshot} heading="h2" />
      </div>
    </div>
  );
}
