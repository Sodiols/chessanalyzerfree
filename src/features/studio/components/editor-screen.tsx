"use client";
import { ArrowUpDown, Bot, ChevronRight, Contrast, Dices, Eraser, Eye, Redo2, RotateCcw, Search, Trash2, Undo2, Users } from "lucide-react";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select } from "@/components/ui/form";
import { formatLine, START_FEN, type Side } from "@/domain/game";
import { sounds } from "@/features/sound/manager";
import { MuteButton } from "@/features/sound/mute-button";
import { cn } from "@/lib/utils";
import { canHoldRight, CASTLING, draftOf, EMPTY, passTargets, setEnPassant, setRight, setTurn, swapColors, toFen, type Right } from "../editor/draft";
import type { Editor } from "../editor/use-editor";
import type { Generated } from "../generator/generate";
import { checkPosition, type Check } from "../validation/check";
import { EditorDesk, type Tool } from "./editor-board";
import { FenField } from "./fen-field";
import { GenerateDialog } from "./generate-dialog";
import { Segments } from "./segments";
import { TurnLine } from "./turn-line";

export type StartMode = "both" | "computer" | "analyze";
/** Said about a generated position for as long as it stays as it was generated. */
export type Note = Pick<Generated, "source" | "puzzle"> & { fen: string };
type Props = {
  editor: Editor;
  orientation: Side;
  setOrientation: (side: Side) => void;
  note: Note | null;
  setNote: (note: Note | null) => void;
  onStart: (mode: StartMode, fen: string) => void;
  /** The game that is still there, and everything about saving. */
  banner: ReactNode;
  files: ReactNode;
};
const START = draftOf(START_FEN);

export default function EditorScreen({ editor, orientation, setOrientation, note, setNote, onStart, banner, files }: Props) {
  const { draft, edit, undo, redo } = editor;
  const [tool, setTool] = useState<Tool>(null);
  const [generating, setGenerating] = useState(false);
  const check = useMemo(() => checkPosition(draft), [draft]);
  const fen = toFen(draft);
  const problems = "issues" in check ? [...new Set(check.issues.flatMap((i) => i.squares))].join(" ") : "";
  const desk = useMemo(() => ({ draft, edit }), [draft, edit]);

  useEffect(() => {
    sounds.prepare("board");
    return sounds.cancel;
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.target as Element | null)?.closest?.("input:not([type=radio], [type=checkbox]), textarea, [role=dialog]")) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const flip = () => setOrientation(orientation === "w" ? "b" : "w");
  const empty = !Object.keys(draft.pieces).length;

  return (
    <EditorDesk editor={desk} orientation={orientation} tool={tool} setTool={setTool} problems={problems}>
      {(board, palette) => (
        <div className="studio pt-2 pb-10 lg:pt-4">
          <div data-area="head" className="flex min-h-10 items-center justify-between gap-3 lg:pb-2">
            <h1 className="text-lg lg:text-xl">Position Studio</h1>
          </div>
          <div data-area="board">
            <div className="board-fit">
              <TurnLine turn={draft.turn} note={check.status === "playable" && check.inCheck ? "in check" : undefined} />
              {board}
              <div role="group" aria-label="Editing" className="mt-2 grid grid-cols-5 gap-1.5">
                <Button aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!editor.canUndo} onClick={undo} className="h-11 w-full px-0 lg:h-10">
                  <Undo2 />
                </Button>
                <Button aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!editor.canRedo} onClick={redo} className="h-11 w-full px-0 lg:h-10">
                  <Redo2 />
                </Button>
                <Button
                  aria-label="Eraser"
                  aria-pressed={tool === "eraser"}
                  title="Eraser. A right click takes a piece off as well."
                  onClick={() => setTool(tool === "eraser" ? null : "eraser")}
                  className={cn("h-11 w-full px-0 lg:h-10", tool === "eraser" && "border-emerald bg-emerald-deep hover:border-emerald hover:bg-emerald-deep")}
                >
                  <Eraser />
                </Button>
                <Button aria-label="Flip board" title="Flip board" onClick={flip} className="h-11 w-full px-0 lg:h-10">
                  <ArrowUpDown />
                </Button>
                <MuteButton className="h-11 w-full px-0 lg:h-10" />
              </div>
            </div>
          </div>
          <div data-area="palette" className="pt-3 max-lg:mx-auto max-lg:w-full max-lg:max-w-[40rem] lg:pt-0">
            {palette}
            <div className="mt-3 grid grid-cols-2 gap-1.5">
              <Setup icon={<Trash2 aria-hidden />} disabled={empty} onClick={() => (edit(() => EMPTY), sounds.play([{ sound: "start", at: 0 }]))}>
                Clear board
              </Setup>
              <Setup icon={<RotateCcw aria-hidden />} onClick={() => edit(() => START)}>
                Start position
              </Setup>
              <Setup icon={<Contrast aria-hidden />} disabled={empty} onClick={() => edit(swapColors)}>
                Swap colors
              </Setup>
              <Setup icon={<Dices aria-hidden />} onClick={() => setGenerating(true)}>
                Generate
              </Setup>
            </div>
          </div>
          <div data-area="side" className="space-y-6 pt-6 xl:pt-10">
            {banner}
            <section aria-label="Is it ready?">
              <Status check={check} empty={empty} onFix={(next) => edit(() => next)} />
              {note?.fen === fen && <GeneratedNote note={note} />}
              <div className="mt-4 grid gap-2">
                <Start icon={<Bot aria-hidden />} primary check={check} onClick={(f) => onStart("computer", f)}>
                  Play computer
                </Start>
                <Start icon={<Users aria-hidden />} check={check} onClick={(f) => onStart("both", f)}>
                  Play both sides
                </Start>
                <Start icon={<Search aria-hidden />} check={check} onClick={(f) => onStart("analyze", f)}>
                  Analyze position
                </Start>
              </div>
            </section>
            <FenField fen={fen} valid={!("issues" in check)} onLoad={(next) => edit(() => next)} />
            {files}
          </div>
          <div data-area="setup" className="space-y-5 pt-6">
            <Segments
              label="Side to move"
              value={draft.turn}
              options={[["w", "White"], ["b", "Black"]]}
              onChange={(turn) => edit((d) => setTurn(d, turn))}
            />
            <Segments
              label="Board seen from"
              value={orientation}
              options={[["w", "White"], ["b", "Black"]]}
              onChange={setOrientation}
            />
            <fieldset>
              <legend className="text-sm font-medium">Castling rights</legend>
              <div className="mt-1 grid grid-cols-[auto_1fr_1fr] items-center gap-x-4 text-sm max-lg:[&_label]:min-h-11 max-lg:[&_label]:items-center">
                {(Object.keys(CASTLING) as Right[]).map((right) => (
                  <Fragment key={right}>
                    {right.toLowerCase() === "k" && <span aria-hidden>{right === "K" ? "White" : "Black"}</span>}
                    <Checkbox label={right.toLowerCase() === "k" ? "Kingside" : "Queenside"} aria-label={CASTLING[right].text} checked={draft.castling[right]} disabled={!draft.castling[right] && !canHoldRight(draft, right)} onChange={(e) => edit((d) => setRight(d, right, e.target.checked))} />
                  </Fragment>
                ))}
              </div>
              <p className="mt-1 text-sm text-soft">Needs the king and that rook on their first squares.</p>
            </fieldset>
            <Advanced editor={editor} />
          </div>
          <GenerateDialog
            open={generating}
            onClose={() => setGenerating(false)}
            onDone={({ draft: next, source, puzzle }) => {
              edit(() => next);
              setNote({ fen: toFen(next), source, puzzle });
              setOrientation(next.turn);
              setGenerating(false);
            }}
          />
        </div>
      )}
    </EditorDesk>
  );
}

function Setup({ icon, children, ...props }: { icon: ReactNode; children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <Button size="sm" className="h-11 w-full justify-start px-2.5 lg:h-9" {...props}>
      {icon}
      {children}
    </Button>
  );
}

function Start({ icon, primary, check, onClick, children }: { icon: ReactNode; primary?: boolean; check: Check; onClick: (fen: string) => void; children: ReactNode }) {
  const fen = check.status === "playable" ? check.fen : null;
  return (
    <Button variant={primary ? "primary" : "secondary"} disabled={!fen} onClick={() => fen && onClick(fen)} className="h-11 w-full">
      {icon}
      {children}
    </Button>
  );
}

const READY: Record<Exclude<Check["status"], "incomplete" | "invalid" | "playable">, string> = { checkmate: "Checkmate", stalemate: "Stalemate", insufficient: "Draw by insufficient material" };

/** What is missing or wrong, in words that say what to do. Nothing on the board changes by itself. */
function Status({ check, empty, onFix }: { check: Check; empty: boolean; onFix: (draft: Editor["draft"]) => void }) {
  const title = check.status === "playable" ? "Ready to play" : check.status === "incomplete" ? (empty ? "An empty board" : "Not finished yet") : check.status === "invalid" ? "This cannot be played yet" : READY[check.status];
  return (
    <div role="status">
      <h2 className={cn("text-lg", check.status === "playable" && "text-emerald", check.status === "invalid" && "text-blunder")}>{title}</h2>
      {"issues" in check ? (
        <ul className="mt-1 space-y-1.5">
          {check.issues.map((issue) => (
            <li key={issue.text}>
              {issue.text}
              {issue.fix && (
                <button type="button" onClick={() => onFix(issue.fix!.draft)} className="ml-2 underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
                  {issue.fix.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1">
          {check.status === "playable"
            ? `${check.fen.split(" ")[1] === "w" ? "White" : "Black"} ${check.inCheck ? "is in check and has to answer it" : "moves first"}.`
            : check.status === "checkmate"
              ? `${check.winner === "w" ? "White" : "Black"} has already won. There is nothing left to play.`
              : "The game is already over here. Change something to play on."}
        </p>
      )}
      {"issues" in check && !empty && <p className="mt-2 text-sm text-soft">You can save it as a draft at any time.</p>}
    </div>
  );
}

function GeneratedNote({ note }: { note: Note }) {
  const [shown, setShown] = useState("");
  return (
    <div className="mt-3 border-l-2 border-emerald pl-3">
      <p>{note.source}</p>
      {note.puzzle &&
        (shown === note.fen ? (
          <p className="figures mt-1 font-medium">{formatLine(note.fen, note.puzzle.line)}</p>
        ) : (
          <Button size="sm" className="mt-2" onClick={() => setShown(note.fen)}>
            <Eye aria-hidden /> Show solution
          </Button>
        ))}
    </div>
  );
}

function Advanced({ editor: { draft, edit } }: { editor: Editor }) {
  const targets = passTargets(draft);
  const options = draft.enPassant && !targets.includes(draft.enPassant) ? [draft.enPassant, ...targets] : targets;
  const number = (key: "halfmove" | "fullmove", min: number, max: number) => (text: string) => {
    const value = Number(text);
    if (text && Number.isInteger(value) && value >= min && value <= max) edit((d) => (d[key] === value ? d : { ...d, [key]: value }), key);
  };
  return (
    <details className="group">
      <summary className="flex min-h-11 list-none items-center gap-1.5 text-sm font-medium lg:min-h-9 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 text-soft transition-transform group-open:rotate-90" /> Advanced settings
      </summary>
      <div className="space-y-4 pt-2 pb-1">
        <Select label="En passant square" value={draft.enPassant ?? ""} disabled={!options.length} onChange={(e) => edit((d) => setEnPassant(d, e.target.value || null))}>
          <option value="">{options.length ? "None" : "No pawn has just moved two squares"}</option>
          {options.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
        <div className="grid grid-cols-2 gap-3">
          <Field key={`h${draft.halfmove}`} label="Halfmove clock" type="number" inputMode="numeric" min={0} max={149} defaultValue={draft.halfmove} onBlur={(e) => number("halfmove", 0, 149)(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          <Field key={`f${draft.fullmove}`} label="Move number" type="number" inputMode="numeric" min={1} max={9999} defaultValue={draft.fullmove} onBlur={(e) => number("fullmove", 1, 9999)(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        </div>
        <p className="text-sm text-soft">The clock counts half-moves since the last capture or pawn move.</p>
      </div>
    </details>
  );
}
