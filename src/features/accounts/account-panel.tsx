"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field } from "@/components/ui/form";
import { Notice } from "@/components/ui/state";
import { cloudEnabled } from "@/config/env";
import type { Game } from "@/domain/game";
import { useTable } from "@/features/storage/provider";
import { openStore, type LocalStore } from "@/features/storage/store";
import { formatDate, messageOf } from "@/lib/utils";
import { browserClient } from "./browser-client";
import { copyGames, deleteCloudGame, listCloudGames, listShares, pendingGames, pullGame, pushGame, revokeShare, type CloudListing, type ShareRow } from "./cloud";
import { useSession } from "./session";

type Report = (text: string, tone?: "info" | "error") => void;

export function Account({ store, report }: { store: LocalStore; report: Report }) {
  const session = useSession();
  if (!cloudEnabled) return null;
  if (session.status !== "signed-in") {
    return (
      <section>
        <h2 className="text-xl">Account</h2>
        <p className="mt-1 max-w-2xl text-soft">You are using the app as a guest. An account lets you save chosen games to the cloud, open them on other devices and share reports.</p>
        <div className="mt-4 flex gap-2">
          <Button asChild variant="primary">
            <Link href="/signup">Create an account</Link>
          </Button>
          <Button asChild>
            <Link href="/login?next=/settings">Sign in</Link>
          </Button>
        </div>
      </section>
    );
  }
  return <SignedIn key={session.userId} store={store} report={report} email={session.email} />;
}

function SignedIn({ store, report, email }: { store: LocalStore; report: Report; email: string }) {
  const client = browserClient()!;
  const sync = useTable("sync");
  const games = useTable("games");
  const [pending, setPending] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [page, setPage] = useState(0);
  const [cloud, setCloud] = useState<Awaited<ReturnType<typeof listCloudGames>> | null>(null);
  const [cloudError, setCloudError] = useState("");
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [guests, setGuests] = useState<Game[]>([]);
  const [dialog, setDialog] = useState<"sign-out" | "delete" | "guest" | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [list, links] = await Promise.all([listCloudGames(browserClient()!, page), listShares(browserClient()!)]);
      setCloud(list);
      setShares(links);
      setCloudError("");
    } catch (e) {
      setCloudError(messageOf(e));
    }
  }, [page]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the cloud, an external system
    void refresh();
  }, [refresh]);
  useEffect(() => {
    void pendingGames(store).then(setPending).catch(() => {});
  }, [store, sync, games]);
  useEffect(() => {
    void openStore("guest").then(async (guest) => {
      const own = new Set((await store.all("games")).map((g) => g.id));
      setGuests((await guest.all("games")).filter((g) => !own.has(g.id)));
      guest.close();
    });
  }, [store, games]);

  const save = async (ids: string[]) => {
    let saved = 0;
    let problem = "";
    for (const [i, id] of ids.entries()) {
      setBusy(`Saving game ${i + 1} of ${ids.length}`);
      try {
        await pushGame(client, store, id);
        saved++;
      } catch (e) {
        problem = messageOf(e);
        // A dead connection or full account fails the same way for the rest. They stay marked as not saved.
        break;
      }
    }
    setBusy("");
    if (problem) report(problem, "error");
    else report(saved === 1 ? "1 game was saved to your account." : `${saved} games were saved to your account.`);
    void refresh();
  };
  const run = async (label: string, task: () => Promise<unknown>, message: string) => {
    setBusy(label);
    try {
      await task();
      report(message);
      await refresh();
    } catch (e) {
      report(messageOf(e), "error");
    }
    setBusy("");
  };
  const local = new Set(games?.map((g) => g.id));
  const failed = sync?.filter((s) => s.state === "failed") ?? [];
  const pages = cloud ? Math.max(1, Math.ceil(cloud.total / cloud.pageSize)) : 1;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl">Account</h2>
          <p className="mt-1 text-soft">Signed in as {email}</p>
        </div>
        <Button onClick={() => setDialog("sign-out")}>Sign out</Button>
      </div>
      {cloudError && (
        <Notice tone="error" action={<Button size="sm" onClick={() => void refresh()}>Try again</Button>}>
          {cloudError}
        </Notice>
      )}
      <div>
        <h3 className="text-base">Saving to the cloud</h3>
        <p className="mt-1 max-w-2xl text-soft">
          {pending.length === 0 ? "Every game on this device is saved to your account." : `${pending.length === 1 ? "1 game has" : `${pending.length} games have`} changes that are only on this device.`} Nothing is uploaded until you choose to.
        </p>
        {failed.length > 0 && <p className="mt-1 text-sm text-mistake">Last attempt failed for {failed.length === 1 ? "1 game" : `${failed.length} games`}: {failed[0].error}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" disabled={!pending.length || !!busy} onClick={() => void save(pending)}>
            {failed.length ? "Try saving again" : "Save changes"}
          </Button>
          {guests.length > 0 && (
            <Button disabled={!!busy} onClick={() => setDialog("guest")}>
              Bring over {guests.length === 1 ? "1 guest game" : `${guests.length} guest games`}
            </Button>
          )}
        </div>
        <p aria-live="polite" className="figures mt-2 text-sm text-soft empty:hidden">
          {busy && `${busy}…`}
        </p>
      </div>

      {!!cloud?.total && (
        <div>
          <h3 className="text-base">Saved in your account</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {cloud.rows.map((g: CloudListing) => (
              <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 flex-1 basis-48 truncate">
                  {g.white} – {g.black} <span className="figures text-sm text-soft">{g.result}, {formatDate(g.playedAt ?? undefined)}</span>
                </span>
                <Button size="sm" disabled={!!busy} onClick={() => void run("Loading the game", () => pullGame(client, store, g.id), "The game is now on this device.")}>
                  {local.has(g.localId) ? "Refresh here" : "Load here"}
                </Button>
                <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => void run("Removing the game", () => deleteCloudGame(client, store, g.id, g.localId), "The game and its shared links were removed from your account. A copy on this device is unchanged.")}>
                  Remove from account
                </Button>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="mt-3 flex items-center gap-3 text-sm">
              <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Newer
              </Button>
              <span className="figures">
                Page {page + 1} of {pages}
              </span>
              <Button size="sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
                Older
              </Button>
            </div>
          )}
        </div>
      )}

      {shares.length > 0 && (
        <div>
          <h3 className="text-base">Shared links</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {shares.map((s) => {
              const expired = !!s.expires_at && Date.parse(s.expires_at) < Date.parse(new Date().toISOString());
              const off = !!s.revoked_at || expired;
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 basis-48">
                    {s.games ? `${s.games.white} – ${s.games.black}` : "Game"}{" "}
                    <span className="text-sm text-soft">
                      created {formatDate(s.created_at)}, {s.revoked_at ? "turned off" : expired ? "expired" : s.expires_at ? `works until ${formatDate(s.expires_at)}` : "no end date"}
                    </span>
                  </span>
                  {!off && (
                    <Button size="sm" disabled={!!busy} onClick={() => void run("Turning off the link", () => revokeShare(client, s.id), "The link no longer works.")}>
                      Turn off link
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div>
        <h3 className="text-base">Delete account</h3>
        <p className="mt-1 max-w-2xl text-soft">Removes your account and everything saved in it, including shared links.</p>
        <Button variant="danger" className="mt-3" onClick={() => setDialog("delete")}>
          Delete account
        </Button>
      </div>

      <SignOut open={dialog === "sign-out"} close={() => setDialog(null)} store={store} pending={pending.length} report={report} />
      <DeleteAccount open={dialog === "delete"} close={() => setDialog(null)} store={store} email={email} />
      <GuestGames open={dialog === "guest"} close={() => setDialog(null)} store={store} games={guests} onCopied={(ids) => void save(ids)} />
    </section>
  );
}

function SignOut({ open, close, store, pending, report }: { open: boolean; close: () => void; store: LocalStore; pending: number; report: Report }) {
  const [remove, setRemove] = useState(false);
  const signOut = async () => {
    const { error } = await browserClient()!.auth.signOut({ scope: "local" });
    if (error) return report("Signing out did not finish. Check your connection and try again.", "error");
    if (remove) await store.destroy();
    close();
  };
  return (
    <Dialog open={open} onOpenChange={close} title="Sign out?" description="Guest games and account games are kept apart, so nobody using this browser as a guest sees your account’s games.">
      <Checkbox label="Also remove this account’s games from this browser" hint={pending ? `${pending} of them ${pending === 1 ? "is" : "are"} not saved to your account and would be lost.` : "They stay in your account."} checked={remove} onChange={(e) => setRemove(e.target.checked)} />
      <div className="mt-4 flex gap-2">
        <Button variant="primary" onClick={() => void signOut()}>
          Sign out
        </Button>
        <Button onClick={close}>Stay signed in</Button>
      </div>
    </Dialog>
  );
}

function DeleteAccount({ open, close, store, email }: { open: boolean; close: () => void; store: LocalStore; email: string }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const remove = async () => {
    const client = browserClient()!;
    const { error: problem } = await client.rpc("delete_own_account");
    if (problem) return setError("The account could not be deleted. Nothing was removed. Try again later.");
    await store.destroy();
    await client.auth.signOut({ scope: "local" });
    router.replace("/");
  };
  return (
    <Dialog open={open} onOpenChange={close} title="Delete your account?" description="Your account, saved games, training history and shared links are deleted now, on this device and in the cloud. This cannot be undone.">
      <Field label={`Type ${email} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" error={error} />
      <div className="mt-4 flex gap-2">
        <Button variant="danger" disabled={typed.trim().toLowerCase() !== email.toLowerCase()} onClick={() => void remove()}>
          Delete account
        </Button>
        <Button onClick={close}>Keep account</Button>
      </div>
    </Dialog>
  );
}

function GuestGames({ open, close, store, games, onCopied }: { open: boolean; close: () => void; store: LocalStore; games: Game[]; onCopied: (ids: string[]) => void }) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const copy = async () => {
    const guest = await openStore("guest");
    await copyGames(guest, store, [...chosen]);
    guest.close();
    close();
    onCopied([...chosen]);
  };
  return (
    <Dialog open={open} onOpenChange={close} title="Bring over guest games" description="Choose the games to copy into your account. They are uploaded, and the guest copies stay on this device.">
      <div className="mb-2 flex gap-2">
        <Button size="sm" onClick={() => setChosen(new Set(games.map((g) => g.id)))}>
          Select all
        </Button>
        <Button size="sm" variant="quiet" onClick={() => setChosen(new Set())}>
          Clear
        </Button>
      </div>
      <div className="max-h-72 overflow-y-auto">
        {games.map((g) => (
          <Checkbox
            key={g.id}
            label={`${g.white.name} – ${g.black.name}`}
            hint={formatDate(g.playedAt)}
            checked={chosen.has(g.id)}
            onChange={(e) => {
              const next = new Set(chosen);
              if (e.target.checked) next.add(g.id);
              else next.delete(g.id);
              setChosen(next);
            }}
          />
        ))}
      </div>
      <Button variant="primary" className="mt-4" disabled={!chosen.size} onClick={() => void copy()}>
        Copy and save {chosen.size || ""}
      </Button>
    </Dialog>
  );
}
