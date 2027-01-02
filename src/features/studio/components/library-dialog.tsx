"use client";
import { Copy, Download, Pencil, Star, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field } from "@/components/ui/form";
import { Notice } from "@/components/ui/state";
import { useStore, useTable } from "@/features/storage/provider";
import { cn, formatDate, messageOf } from "@/lib/utils";
import { copyOf, localLibrary, search } from "../library/library";
import { readRecord, type SavedPosition } from "../library/record";
import { checkPosition } from "../validation/check";

const MiniBoard = dynamic(() => import("./mini-board"), { ssr: false, loading: () => <div className="aspect-square w-full rounded-sm bg-square-dark/40" /> });

type Props = {
  open: boolean;
  onClose: () => void;
  onEdit: (record: SavedPosition) => void;
  onPlay: (record: SavedPosition) => void;
  onAnalyze: (record: SavedPosition) => void;
  onRename: (record: SavedPosition) => void;
  onExport: (record: SavedPosition) => void;
};
const STATE = { incomplete: "Draft, not finished", invalid: "Draft, not playable yet", playable: "", checkmate: "Checkmate", stalemate: "Stalemate", insufficient: "Drawn" };

export function LibraryDialog({ open, onClose, ...actions }: Props) {
  const store = useStore();
  const rows = useTable("positions");
  const [text, setText] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState("");
  const records = useMemo(() => rows?.map(readRecord), [rows]);
  const good = records?.filter((r) => r !== null) ?? [];
  const damaged = (records?.length ?? 0) - good.length;
  const shown = search(good, text, favorites);
  const act = (work: Promise<void>) => void work.then(() => setError(""), (e) => setError(messageOf(e)));
  const library = store && localLibrary(store);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Saved positions" description="Kept in this browser, apart from your imported games." className="max-w-4xl">
      {!!rows?.length && (
        <div className="mb-4 flex flex-wrap items-end gap-x-5 gap-y-2">
          <Field label="Search" type="search" value={text} onChange={(e) => setText(e.target.value)} className="min-w-48 flex-1" />
          <Checkbox label="Favorites only" checked={favorites} onChange={(e) => setFavorites(e.target.checked)} />
        </div>
      )}
      {error && (
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      )}
      {damaged > 0 && (
        <Notice className="mb-4">
          {damaged === 1 ? "One saved position" : `${damaged} saved positions`} could not be read and {damaged === 1 ? "is" : "are"} not shown. Nothing was deleted.
        </Notice>
      )}
      {!shown.length && <p className="py-6 text-soft">{!rows ? "Opening your positions…" : good.length ? "No position matches this search." : "Nothing saved yet. Set something up and choose “Save position”."}</p>}
      <ul className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
        {shown.map((r) => {
          const check = checkPosition(r.draft);
          const playable = check.status === "playable";
          const moves = r.played ? r.played.tree.nodes.length : 0;
          return (
            <li key={r.id} className="grid grid-cols-[7.5rem_1fr] gap-3">
              <MiniBoard pieces={r.draft.pieces} label={`Board of ${r.name}`} />
              <div className="flex min-w-0 flex-col">
                <div className="-mt-2 flex items-center gap-1">
                  <h3 className="min-w-0 flex-1 text-base break-words">{r.name}</h3>
                  <Icon label={r.favorite ? `Remove ${r.name} from favorites` : `Add ${r.name} to favorites`} pressed={r.favorite} onClick={() => library && act(library.save({ ...r, favorite: !r.favorite }))}>
                    <Star className={cn(r.favorite && "fill-emerald text-emerald")} />
                  </Icon>
                </div>
                <p className="text-sm text-soft">
                  {[STATE[check.status], `${r.draft.turn === "w" ? "White" : "Black"} to move`, moves > 0 && `${moves} ${moves === 1 ? "move" : "moves"} played`].filter(Boolean).join(", ")}
                </p>
                {r.description && <p className="line-clamp-2 text-sm">{r.description}</p>}
                <p className="text-sm text-soft" title={`Created ${formatDate(r.createdAt)}`}>
                  Changed {formatDate(r.updatedAt)}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Button size="sm" aria-label={`Edit ${r.name}`} onClick={() => actions.onEdit(r)}>
                    Edit
                  </Button>
                  <Button size="sm" aria-label={`Play ${r.name}`} disabled={!playable && !moves} onClick={() => actions.onPlay(r)}>
                    Play
                  </Button>
                  <Button size="sm" aria-label={`Analyze ${r.name}`} disabled={!playable && !moves} onClick={() => actions.onAnalyze(r)}>
                    Analyze
                  </Button>
                </div>
                <div className="mt-1 -ml-2 flex">
                  <Icon label={`Rename ${r.name}`} onClick={() => actions.onRename(r)}>
                    <Pencil />
                  </Icon>
                  <Icon label={`Duplicate ${r.name}`} onClick={() => library && act(library.save(copyOf(r)))}>
                    <Copy />
                  </Icon>
                  <Icon label={`Export ${r.name}`} disabled={"issues" in check} onClick={() => actions.onExport(r)}>
                    <Download />
                  </Icon>
                  {deleting === r.id ? (
                    <Button size="sm" variant="danger" autoFocus onBlur={() => setDeleting("")} onClick={() => library && act(library.remove(r.id))}>
                      Delete for good
                    </Button>
                  ) : (
                    <Icon label={`Delete ${r.name}`} onClick={() => setDeleting(r.id)}>
                      <Trash2 />
                    </Icon>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

const Icon = ({ label, pressed, disabled, onClick, children }: { label: string; pressed?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) => (
  <Button variant="quiet" size="icon" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick} className="max-sm:size-11">
    {children}
  </Button>
);
