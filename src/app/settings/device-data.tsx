"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SettingsSection } from "@/components/settings-section";
import { Dialog } from "@/components/ui/dialog";
import { site } from "@/config/site";
import { useTable } from "@/features/storage/provider";
import { deleteGame, TABLES, type LocalStore } from "@/features/storage/store";
import { download, formatDate, messageOf } from "@/lib/utils";
import type { Report } from "./settings";

const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

export function DeviceData({ store, report }: { store: LocalStore; report: Report }) {
  const games = useTable("games");
  const positions = useTable("positions");
  const continuations = useTable("continuations");
  const [used, setUsed] = useState("");
  const [confirm, setConfirm] = useState<{ title: string; text: string; action: string; run: () => Promise<void> } | null>(null);
  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => e.usage !== undefined && setUsed(size(e.usage)));
  }, [games, positions, continuations]);

  const exportAll = async () => {
    const data = { format: "chess-analysis-backup", version: 1, exportedAt: new Date().toISOString(), games: await store.all("games"), analyses: await store.all("analyses"), puzzles: await store.all("puzzles"), attempts: await store.all("attempts"), schedules: await store.all("schedules"), players: await store.all("players"), positions: await store.all("positions"), continuations: await store.all("continuations") };
    download(`${site.name.toLowerCase()}-backup-${data.exportedAt.slice(0, 10)}.json`, JSON.stringify(data), "application/json");
  };
  const exportPgn = async () => download("chess-games.pgn", (await store.all("games")).map((g) => g.pgn).join("\n\n") + "\n", "application/x-chess-pgn");
  const act = async (task: () => Promise<void>, message: string) => {
    try {
      await task();
      report(message);
    } catch (e) {
      report(messageOf(e), "error");
    }
    setConfirm(null);
  };

  return (
    <SettingsSection
      title="Games on this device"
      intro={store.persistent ? `Games, analysis and training are stored in this browser${used ? `, using about ${used}` : ""}. Clearing the browser’s site data removes them.` : "This browser is not allowing storage, so games are kept only until you close this tab. Export anything you want to keep."}
    >
      <div className="flex flex-wrap gap-2">
        <Button disabled={!games?.length} onClick={exportPgn}>
          Export all games as PGN
        </Button>
        <Button disabled={!games?.length && !positions?.length && !continuations?.length} onClick={exportAll}>
          Export everything as JSON
        </Button>
        <Button onClick={() => void act(() => store.clear("evals"), "Cached engine searches were cleared. Your games and results are unchanged.")}>Clear engine cache</Button>
        <Button
          variant="danger"
          onClick={() =>
            setConfirm({
              title: "Delete everything on this device?",
              text: `This removes ${games?.length ?? 0} games with their analysis and training, ${positions?.length ?? 0} saved positions and ${continuations?.length ?? 0} continued games from this browser. It cannot be undone. Games saved to a cloud account stay in the account.`,
              action: "Delete everything",
              run: () => act(async () => { for (const table of TABLES) await store.clear(table); }, "Everything on this device was deleted."),
            })
          }
        >
          Delete everything
        </Button>
      </div>
      {!!games?.length && (
        <ul className="mt-5 max-h-96 divide-y divide-line overflow-y-auto border-y border-line" tabIndex={0} aria-label="Saved games">
          {[...games].sort((a, b) => b.importedAt.localeCompare(a.importedAt)).map((g) => (
            <li key={g.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate">
                {g.white.name} – {g.black.name} <span className="text-sm text-soft">{formatDate(g.playedAt)}</span>
              </span>
              <Button
                size="sm"
                variant="quiet"
                aria-label={`Delete ${g.white.name} against ${g.black.name}`}
                onClick={() =>
                  setConfirm({
                    title: "Delete this game?",
                    text: `${g.white.name} against ${g.black.name}, with its analysis and any training positions made from it, will be removed from this device. This cannot be undone.`,
                    action: "Delete game",
                    run: () => act(() => deleteGame(store, g.id), "The game was deleted from this device."),
                  })
                }
              >
                Delete
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)} title={confirm?.title ?? ""} description={confirm?.text}>
        <div className="flex gap-2">
          <Button variant="danger" onClick={() => void confirm?.run()}>
            {confirm?.action}
          </Button>
          <Button onClick={() => setConfirm(null)}>Keep</Button>
        </div>
      </Dialog>
    </SettingsSection>
  );
}
