"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { SettingsSection } from "@/components/settings-section";
import { Field, Select } from "@/components/ui/form";
import { browserClient } from "@/features/accounts/browser-client";
import { linkPlayer, mergePlayers, syncPlayer, unlinkPlayer } from "@/features/accounts/players";
import { useSession } from "@/features/accounts/session";
import { chessComUsername, lichessUsername } from "@/features/imports/contract";
import { useTable } from "@/features/storage/provider";
import type { LinkedPlayer, LocalStore } from "@/features/storage/store";
import { formatDate, messageOf } from "@/lib/utils";
import type { Report } from "./settings";
import { VerifyChessCom } from "./verify-chesscom";

/** What the server is set up for. Both need an account, because that is where the proof is kept. */
export type CanVerify = Record<LinkedPlayer["provider"], boolean>;

export function Usernames({ store, report, canVerify }: { store: LocalStore; report: Report; canVerify: CanVerify }) {
  const players = useTable("players");
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const [provider, setProvider] = useState<LinkedPlayer["provider"]>("lichess");
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState("");
  const [busy, setBusy] = useState("");
  const [verifying, setVerifying] = useState<LinkedPlayer | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (signedIn) void mergePlayers(browserClient()!, store).catch(() => {});
  }, [signedIn, store]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = (provider === "chesscom" ? chessComUsername : lichessUsername).safeParse(name);
    if (!parsed.success) return setInvalid(parsed.error.issues[0].message);
    setInvalid("");
    const player = await linkPlayer(store, provider, parsed.data);
    if (signedIn) await browserClient()!.from("players").insert({ provider, username: parsed.data });
    setName("");
    report(`${player.username} is saved as one of your usernames.`);
  };
  const update = async (player: LinkedPlayer) => {
    controller.current?.abort();
    const own = (controller.current = new AbortController());
    setBusy(`Checking for new games by ${player.username}`);
    try {
      const { added, skipped } = await syncPlayer(store, player, (done, total) => setBusy(`Importing game ${done} of ${total}`), own.signal);
      report(`${added === 0 ? "No new games" : added === 1 ? "1 new game" : `${added} new games`} for ${player.username}.${skipped ? ` ${skipped} could not be used, such as variants.` : ""}`);
    } catch (e) {
      if (!own.signal.aborted) report(messageOf(e), "error");
    } finally {
      setBusy("");
    }
  };
  const verify = async () => {
    const response = await fetch("/api/link/lichess/start", { method: "POST" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { url?: string } | null;
    if (response?.ok && body?.url) window.location.assign(body.url);
    else report("Lichess verification could not be started. Try again later.", "error");
  };

  return (
    <SettingsSection title="Your usernames" intro="Save your public Chess.com or Lichess names so the app knows which side is you. No password is needed, and none is ever asked for.">
      {!!players?.length && (
        <ul className="mb-4 divide-y divide-line border-b border-line">
          {players.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-52">
                <p className="truncate font-medium">{p.username}</p>
                <p className="text-sm text-soft">
                  {p.provider === "lichess" ? "Lichess" : "Chess.com"}, {p.verified ? "verified" : "not verified"}
                  {p.lastSync && `, last checked ${formatDate(p.lastSync)}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {signedIn && canVerify[p.provider] && !p.verified && (
                  <Button size="sm" onClick={() => (p.provider === "lichess" ? void verify() : setVerifying(p))}>
                    Verify with {p.provider === "lichess" ? "Lichess" : "Chess.com"}
                  </Button>
                )}
                <Button size="sm" disabled={!!busy} onClick={() => void update(p)}>
                  Import latest games
                </Button>
                <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => void unlinkPlayer(store, p, signedIn ? browserClient() : null).then(() => report(`${p.username} was removed. Imported games are still here.`))}>
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {session.status === "guest" && players?.some((p) => !p.verified && canVerify[p.provider]) && (
        <p className="mb-4 text-sm text-soft">
          <Link href="/login?next=/settings" className="underline underline-offset-4">
            Sign in
          </Link>{" "}
          to prove that a name is yours.
        </p>
      )}
      {verifying && (
        <VerifyChessCom
          username={verifying.username}
          onClose={() => setVerifying(null)}
          onVerified={() => {
            setVerifying(null);
            void linkPlayer(store, "chesscom", verifying.username, true).then(() => report(`${verifying.username} is verified. You can put your old location back on Chess.com.`));
          }}
        />
      )}
      <p aria-live="polite" className="figures mb-3 text-sm text-soft empty:hidden">
        {busy && `${busy}…`}
      </p>
      <form onSubmit={add} noValidate className="grid max-w-xl items-start gap-3 sm:grid-cols-[9rem_1fr_auto]">
        <Select label="Site" value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)}>
          <option value="lichess">Lichess</option>
          <option value="chesscom">Chess.com</option>
        </Select>
        <Field label="Public username" value={name} onChange={(e) => setName(e.target.value)} error={invalid} autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <Button type="submit" className="sm:mt-6">
          Save username
        </Button>
      </form>
    </SettingsSection>
  );
}
