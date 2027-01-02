"use client";
import { BookmarkPlus, FolderOpen, Save } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Loading, Notice } from "@/components/ui/state";
import { site } from "@/config/site";
import { START_FEN, type Side } from "@/domain/game";
import { sounds } from "@/features/sound/manager";
import { useStore } from "@/features/storage/provider";
import { download, messageOf } from "@/lib/utils";
import { draftOf, readFen, toFen } from "../editor/draft";
import { useEditor } from "../editor/use-editor";
import { levelOf } from "../engine/levels";
import { treePgn } from "../gameplay/pgn";
import { endingText, newTree, originFen } from "../gameplay/tree";
import { usePlay } from "../gameplay/use-play";
import { localLibrary } from "../library/library";
import type { Played, SavedPosition } from "../library/record";
import { checkFen, checkPosition } from "../validation/check";
import type { Note, StartMode } from "./editor-screen";
import { LibraryDialog } from "./library-dialog";
import { PlayScreen, type Session } from "./play-screen";
import { NO_DETAILS, SaveDialog, type Details } from "./save-dialog";
import { SetupDialog } from "./setup-dialog";

const EditorScreen = dynamic(() => import("./editor-screen"), { ssr: false, loading: () => <Loading>Setting up the board…</Loading> });

/** A new address, such as another position from the analyzer, starts over. */
export function Studio() {
  const params = useSearchParams();
  const fen = params.get("fen");
  const side = params.get("side");
  return <Desk key={fen ?? ""} fen={fen} side={side === "b" ? "b" : "w"} />;
}

const name = (player: Side | undefined, side: Side, level?: number) => (!player ? (side === "w" ? "White" : "Black") : player === side ? "You" : `Stockfish, ${levelOf(level ?? 3).name}`);
const fileName = (text: string) => text.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) || "position";
const moveCount = (n: number) => `${n} ${n === 1 ? "move" : "moves"}`;

function exportPlayed(title: string, played: Played, over: Played["end"]) {
  const { tree, player, level } = played;
  const pgn = treePgn(tree, { event: title, white: name(player, "w", level), black: name(player, "b", level), result: over?.result ?? "*", date: new Date().toISOString(), ...(over && { termination: endingText(over) }) });
  download(`${fileName(title)}.pgn`, pgn, "application/x-chess-pgn");
}

/**
 * Three states that never mix: the draft in the editor, the legal position a game starts from, and the game itself. Going back to
 * the editor keeps the game until another one is started.
 */
function Desk({ fen, side }: { fen: string | null; side: Side }) {
  const store = useStore();
  const editor = useEditor();
  const play = usePlay(newTree(START_FEN));
  const [session, setSession] = useState<Session | null>(null);
  const [screen, setScreen] = useState<"edit" | "play">("edit");
  const [orientation, setOrientation] = useState<Side>(side);
  const [note, setNote] = useState<Note | null>(null);
  const [record, setRecord] = useState<SavedPosition | null>(null);
  const [library, setLibrary] = useState(false);
  const [saving, setSaving] = useState<{ record: SavedPosition | null } | null>(null);
  const [setup, setSetup] = useState<{ fen: string; choose?: boolean } | null>(null);
  /** Waits for a yes, because it would replace a game with moves in it. */
  const [waiting, setWaiting] = useState<(() => void) | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const { edit } = editor;

  useEffect(() => {
    if (!fen) return;
    const read = checkFen(readFen(fen));
    if ("draft" in read) edit(() => read.draft);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the address once, which the server does not know
    else setMessage({ tone: "error", text: `The position in the link could not be opened. ${read.error}` });
  }, [fen, edit]);

  const played = play.tree.nodes.length;
  /** Both kinds of start go through here, so a game is never replaced without a word. */
  const replacing = (go: () => void) => (session && played ? setWaiting(() => go) : go());
  const start = (next: Session, from: string) => {
    play.dispatch({ type: "load", tree: newTree(from) });
    setSession(next);
    setOrientation(next.player ?? orientation);
    setScreen("play");
    setSetup(null);
    setMessage(null);
    sounds.play([{ sound: "start", at: 0 }]);
  };
  const onStart = (mode: StartMode, from: string) => replacing(() => (mode === "computer" ? setSetup({ fen: from }) : start({ mode }, from)));

  const inPlay = screen === "play" && !!session;
  const origin = originFen(play.tree);
  /** The game belongs to the draft only while the draft is where it began. */
  const belongs = !!session && played > 0 && (inPlay || toFen(editor.draft) === origin);
  const current = (): Pick<SavedPosition, "draft" | "played"> => ({
    draft: inPlay ? draftOf(origin) : editor.draft,
    ...(belongs && session && { played: { mode: session.mode, tree: play.tree, at: play.at, end: play.end, ...(session.mode === "computer" && { player: session.player, level: session.level }) } }),
  });
  /** Saving over a record must not drop a game that is stored in it. */
  const mayOverwrite = !!record && (!record.played || belongs);

  const write = async (next: SavedPosition): Promise<string | void> => {
    if (!store) return "The storage of this browser is not open yet. Try again in a moment.";
    try {
      await localLibrary(store).save(next);
    } catch (e) {
      return messageOf(e);
    }
  };
  const save = async (details: Details) => {
    const now = new Date().toISOString();
    const existing = saving?.record;
    const next: SavedPosition = existing ? { ...existing, ...details, updatedAt: now } : { version: 1, id: crypto.randomUUID(), ...details, ...current(), createdAt: now, updatedAt: now };
    const problem = await write(next);
    if (problem) return problem;
    if (!existing || existing.id === record?.id) setRecord(next);
    setSaving(null);
    setMessage({ tone: "info", text: `“${next.name}” is saved in this browser.` });
  };
  const update = async () => {
    if (!record) return;
    const next: SavedPosition = { ...record, played: undefined, ...current(), updatedAt: new Date().toISOString() };
    const problem = await write(next);
    if (!problem) setRecord(next);
    setMessage(problem ? { tone: "error", text: problem } : { tone: "info", text: `“${next.name}” was updated.` });
  };

  const open = (next: SavedPosition, then: "edit" | "play" | "analyze") =>
    replacing(() => {
      const { played: game } = next;
      setRecord(next);
      setLibrary(false);
      setMessage(null);
      edit(() => next.draft);
      if (game) {
        play.dispatch({ type: "load", tree: game.tree, at: game.at, end: game.end });
        setSession(then === "analyze" ? { mode: "analyze" } : { mode: game.mode, player: game.player, level: game.level });
        setOrientation(game.player ?? "w");
      } else {
        play.dispatch({ type: "load", tree: newTree(START_FEN) });
        setSession(null);
      }
      const check = checkPosition(next.draft);
      if (then === "edit" || (!game && check.status !== "playable")) return setScreen("edit");
      if (game) return setScreen("play");
      setScreen("edit");
      if (check.status === "playable") {
        if (then === "analyze") start({ mode: "analyze" }, check.fen);
        else setSetup({ fen: check.fen, choose: true });
      }
    });

  const files = (
    <section aria-label="Saving" className="space-y-2">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-1.5">
        {mayOverwrite && (
          <Button size="sm" className="h-11 w-full justify-start px-3 lg:h-9" onClick={() => void update()}>
            <Save aria-hidden /> Save changes
          </Button>
        )}
        <Button size="sm" className="h-11 w-full justify-start px-3 lg:h-9" onClick={() => setSaving({ record: null })}>
          <BookmarkPlus aria-hidden /> {mayOverwrite ? "Save as new" : "Save position"}
        </Button>
        <Button size="sm" className="h-11 w-full justify-start px-3 lg:h-9" onClick={() => setLibrary(true)}>
          <FolderOpen aria-hidden /> Saved positions
        </Button>
      </div>
      {record && <p className="truncate text-sm text-soft">Open: {record.name}</p>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </section>
  );
  const banner = session && (
    <div className="border-l-2 border-emerald pl-3">
      <p>{played ? `Your game is kept, with ${moveCount(played)}.` : "The position you started from is still open."}</p>
      <Button size="sm" className="mt-2 max-lg:h-11" onClick={() => setScreen("play")}>
        Back to the game
      </Button>
    </div>
  );

  return (
    <>
      {inPlay ? (
        <PlayScreen
          session={session}
          setSession={setSession}
          play={play}
          store={store}
          orientation={orientation}
          setOrientation={setOrientation}
          onEdit={(which) => {
            edit(() => draftOf(which === "start" ? origin : play.spot.fen));
            setScreen("edit");
          }}
          onExport={() => exportPlayed(record?.name ?? `${site.name} practice`, current().played!, play.over)}
          files={files}
        />
      ) : (
        <EditorScreen editor={editor} orientation={orientation} setOrientation={setOrientation} note={note} setNote={setNote} onStart={onStart} banner={banner} files={files} />
      )}
      {setup && (
        <SetupDialog
          fen={setup.fen}
          onClose={() => setSetup(null)}
          onStart={(player, level) => start({ mode: "computer", player, level }, setup.fen)}
          onBoth={setup.choose ? () => start({ mode: "both" }, setup.fen) : undefined}
        />
      )}
      {saving && <SaveDialog title={saving.record ? "Change the details" : "Save this position"} initial={saving.record ?? NO_DETAILS} onClose={() => setSaving(null)} onSave={save} />}
      <LibraryDialog
        open={library}
        onClose={() => setLibrary(false)}
        onEdit={(r) => open(r, "edit")}
        onPlay={(r) => open(r, "play")}
        onAnalyze={(r) => open(r, "analyze")}
        onRename={(r) => setSaving({ record: r })}
        onExport={(r) => {
          const check = checkPosition(r.draft);
          if (r.played?.tree.children.length) exportPlayed(r.name, r.played, r.played.end);
          else if ("fen" in check) download(`${fileName(r.name)}.fen`, `${check.fen}\n`, "text/plain");
        }}
      />
      <Dialog open={!!waiting} onOpenChange={(o) => !o && setWaiting(null)} title="Replace the game you played?" description={`It has ${moveCount(played)}. Save it first if you want to keep it.`} className="sheet max-w-md">
        <div className="grid gap-2">
          <Button
            variant="danger"
            className="h-11"
            onClick={() => {
              setWaiting(null);
              waiting?.();
            }}
          >
            Replace it
          </Button>
          <Button className="h-11" onClick={() => setWaiting(null)}>
            Keep it
          </Button>
        </div>
      </Dialog>
    </>
  );
}
