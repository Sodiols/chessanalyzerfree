"use client";
import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/state";

type Answer = { code?: string; verified?: boolean; error?: string };

async function ask(username: string): Promise<Answer> {
  const response = await fetch("/api/link/chesscom", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) }).catch(() => null);
  return ((await response?.json().catch(() => null)) as Answer | null) ?? { error: "The server could not be reached. Check your connection and try again." };
}

/** Mounted while it is open. Asking for the code also checks the name, and finds a code that is already in place. */
export function VerifyChessCom({ username, onVerified, onClose }: { username: string; onVerified: () => void; onClose: () => void }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const verified = useRef(onVerified);
  useEffect(() => {
    let current = true;
    void ask(username).then((a) => {
      if (!current) return;
      if (a.verified) verified.current();
      else setAnswer(a);
    });
    return () => {
      current = false;
    };
  }, [username]);

  const check = async () => {
    setBusy(true);
    const next = await ask(username);
    setBusy(false);
    if (next.verified) return onVerified();
    setChecked(!next.error);
    // A failed check keeps the code on screen.
    setAnswer((old) => ({ code: next.code ?? old?.code, error: next.error }));
  };

  return (
    <Dialog open onOpenChange={onClose} title={`Verify ${username} on Chess.com`} description="Only the owner of a profile can change it. A short code there proves that it is yours. Plytrace never asks for your password.">
      {!answer && <p role="status" className="text-soft">Getting your code…</p>}
      {answer?.code && (
        <ol className="list-decimal space-y-4 pl-5">
          <li>
            Copy this code.
            <div className="mt-2 flex gap-2">
              <input readOnly value={answer.code} aria-label="Your code" onFocus={(e) => e.target.select()} className="figures h-10 w-full min-w-0 rounded-md border border-line-strong bg-canvas px-3" />
              <Button onClick={() => void navigator.clipboard.writeText(answer.code!).then(() => setCopied(true), () => {})}>
                <Copy aria-hidden /> {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </li>
          <li>
            Open your{" "}
            <a href="https://www.chess.com/settings" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              Chess.com settings
            </a>
            , paste it into <strong>Location</strong> in your profile, and save.
          </li>
          <li>Come back and check. Once it is verified you can put your old location back.</li>
        </ol>
      )}
      <div aria-live="polite">
        {answer?.error && <Notice tone="error" className="mt-4">{answer.error}</Notice>}
        {checked && !answer?.error && <Notice className="mt-4">The code is not in the public profile yet. Chess.com can take a while to publish a change. Leave it there and check again in a few minutes. The code stays the same if you close this.</Notice>}
      </div>
      {answer && (
        <Button variant="primary" className="mt-5 w-full" disabled={busy} onClick={() => void check()}>
          {busy ? "Checking your profile…" : answer.code ? "Check my profile" : "Try again"}
        </Button>
      )}
    </Dialog>
  );
}
