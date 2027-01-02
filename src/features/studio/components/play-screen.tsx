"use client";
import { ArrowLeftRight, Download, Flag, Handshake, Pencil, RotateCcw, Search } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { MoveInput } from "@/components/board";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Select } from "@/components/ui/form";
import { opposite, type Side } from "@/domain/game";
import type { LocalStore } from "@/features/storage/store";
import { levelOf } from "../engine/levels";
import { customDepth, QUICK, STANDARD_LIVE } from "../engine/use-live";
import { endingText, resigned, type Ending } from "../gameplay/tree";
import type { Play } from "../gameplay/use-play";
import { usePractice } from "../gameplay/use-practice";
import type { Played } from "../library/record";
import { EngineProblem, HintButton, LastMove, LineGraph, LineSummary, NextMoves, PlayBoard } from "./play-parts";
import { Segments } from "./segments";
import { TreeMoves } from "./tree-moves";
import { FenField } from "./fen-field";

export type Session = Pick<Played, "mode" | "player" | "level">;
type Props = {
  session: Session;
  setSession: (session: Session) => void;
  play: Play;
  store: LocalStore | null;
  orientation: Side;
  setOrientation: (side: Side) => void;
  onEdit: (which: "start" | "current") => void;
  onExport: () => void;
  files: ReactNode;
};
const TITLE = { both: "Play both sides", computer: "Play the computer", analyze: "Analysis" };
type Depth = "quick" | "standard" | "custom";

/** A headline from the side of the person, and how it came about. */
export const resultTitle = ({ result }: Ending, player?: Side) => (result === "1/2-1/2" ? "A draw" : !player ? (result === "1-0" ? "White wins" : "Black wins") : (result === "1-0") === (player === "w") ? "You won" : "You lost");

export function PlayScreen({ session, setSession, play, store, orientation, setOrientation, onEdit, onExport, files }: Props) {
  const { mode } = session;
  const player = mode === "computer" ? (session.player ?? "w") : null;
  const analyzing = mode === "analyze";
  // Help has to be asked for, except in the analysis, which is nothing else.
  const [evaluate, setEvaluate] = useState(analyzing);
  const [judging, setJudging] = useState(analyzing);
  const [depth, setDepth] = useState<Depth>("standard");
  const [custom, setCustom] = useState(22);
  const [count, setCount] = useState(3);
  const [leaving, setLeaving] = useState(false);
  const settings = { ...(depth === "quick" ? QUICK : depth === "standard" ? STANDARD_LIVE : customDepth(custom)), lines: analyzing ? count : 1 };
  const practice = usePractice({ play, store, player, level: session.level ?? 3, evaluate, feedback: judging, settings });
  const { dispatch, over, at, tip, spot } = play;
  const flip = useCallback(() => setOrientation(opposite(orientation)), [orientation, setOrientation]);
  const live = player && at !== tip;
  const yours = player && !over && !practice.computer.thinking && !live;

  useEffect(() => {
    // A phone would otherwise stay where the last screen was scrolled to.
    window.scrollTo({ top: 0 });
  }, []);

  const analyze = () => {
    setEvaluate(true);
    setJudging(true);
    setSession({ mode: "analyze" });
  };
  const edit = () => (at ? setLeaving(true) : onEdit("start"));
  const tall = "h-11 w-full lg:h-10";

  return (
    <div className="studio pt-2 pb-10 lg:pt-4">
      <div data-area="head" className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 lg:pb-3">
        <h1 className="text-lg lg:text-xl">{TITLE[mode]}</h1>
        {player && <p className="text-soft lg:w-full">{`${levelOf(session.level ?? 3).name}, you are ${player === "w" ? "White" : "Black"}`}</p>}
      </div>
      <div data-area="board">
        <PlayBoard play={play} practice={practice} orientation={orientation} flip={flip} evaluate={evaluate} lines={analyzing} player={player} label={TITLE[mode]} />
      </div>
      <div data-area="side" className="flex flex-col gap-4 pt-4 lg:max-h-[calc(100dvh-5.5rem)] lg:min-h-[32rem] xl:pt-9">
        {over && !analyzing && (
          <section aria-label="Result" role="status">
            <h2 className="text-xl">{resultTitle(over, player ?? undefined)}</h2>
            <p className="mt-0.5">{endingText(over)}.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="primary" onClick={analyze} className={tall}>
                <Search aria-hidden /> Analyze game
              </Button>
              <Button onClick={() => dispatch({ type: "restart" })} className={tall}>
                <RotateCcw aria-hidden /> Play again
              </Button>
            </div>
          </section>
        )}
        {practice.computer.error && <EngineProblem message={practice.computer.error} retry={practice.computer.retry} />}
        {!over && player && (
          <p role="status" className="text-lg font-semibold">
            {live ? "You are looking at an earlier move" : practice.computer.thinking ? "The computer’s turn" : "Your move"}
          </p>
        )}
        {live && (
          <Button onClick={() => dispatch({ type: "go", id: tip })} className={tall}>
            Back to the game
          </Button>
        )}
        <LastMove play={play} practice={practice} on={judging} />
        {analyzing && <NextMoves play={play} live={practice.live} on={evaluate} depth={settings.depth} />}
        {practice.move && <MoveInput fen={spot.fen} onMove={practice.move} />}
        {player && !over && <HintButton practice={practice} disabled={!yours} />}
        <div className="flex flex-col rounded-md bg-panel max-lg:max-h-96 lg:min-h-36 lg:flex-1">
          <TreeMoves play={play} markOf={practice.feedback.markOf} fixed={!!player} className="lg:flex-1" empty={player ? "Your game appears here." : "Play a move for either side. Step back and play another one to compare them."} />
        </div>
        {analyzing && judging && <LineGraph play={play} feedback={practice.feedback} />}
      </div>
      <div data-area="setup" className="space-y-5 pt-6 xl:pt-0">
        {analyzing && (
          <div className="space-y-4">
            <Checkbox label="Engine" hint="Evaluation, arrows and best moves" checked={evaluate} onChange={(e) => setEvaluate(e.target.checked)} />
            <Segments label="Depth" value={depth} options={[["quick", "Quick"], ["standard", "Standard"], ["custom", "Custom"]]} onChange={setDepth} />
            <div className="grid grid-cols-2 gap-3">
              {depth === "custom" && (
                <Field
                  label="Depth, 1 to 40"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={40}
                  defaultValue={custom}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isInteger(n) && n >= 1 && n <= 40) setCustom(n);
                  }}
                />
              )}
              <Select label="Lines" value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </div>
          </div>
        )}
        <div>
          {!analyzing && <Checkbox label="Show evaluation" checked={evaluate} onChange={(e) => setEvaluate(e.target.checked)} />}
          <Checkbox label="Judge my moves" hint={player ? "Tells you how good each move was" : "A badge on every move that was compared"} checked={judging} onChange={(e) => setJudging(e.target.checked)} />
        </div>
        <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
          {!over && spot.claim && !live && (!player || yours) && (
            <Small icon={<Handshake aria-hidden />} onClick={() => dispatch({ type: "end", ending: { result: "1/2-1/2", by: spot.claim! } })}>
              Claim a draw
            </Small>
          )}
          {player && !over && (
            <>
              <Small icon={<ArrowLeftRight aria-hidden />} onClick={() => (setSession({ ...session, player: opposite(player) }), setOrientation(opposite(player)))}>
                Switch sides
              </Small>
              <Small icon={<Flag aria-hidden />} onClick={() => dispatch({ type: "end", ending: resigned(player) })}>
                Resign
              </Small>
            </>
          )}
          {!analyzing && !over && tip > 0 && (
            <Small icon={<RotateCcw aria-hidden />} onClick={() => dispatch({ type: "restart" })}>
              Restart
            </Small>
          )}
          {analyzing && at > 0 && (
            <Small icon={<RotateCcw aria-hidden />} onClick={() => dispatch({ type: "go", id: 0 })}>
              Back to the start
            </Small>
          )}
          {!analyzing && !over && (
            <Small icon={<Search aria-hidden />} onClick={analyze}>
              Analyze game
            </Small>
          )}
          <Small icon={<Pencil aria-hidden />} onClick={edit}>
            Edit position
          </Small>
          <Small icon={<Download aria-hidden />} disabled={!tip} onClick={onExport}>
            Export PGN
          </Small>
        </div>
        {files}
        <FenField fen={spot.fen} valid />
        {analyzing && judging && <LineSummary play={play} feedback={practice.feedback} />}
      </div>
      <Dialog open={leaving} onOpenChange={setLeaving} title="Back to the editor" description="Your game stays as it is until you start another one." className="sheet max-w-md">
        <div className="grid gap-2">
          <Button variant="primary" className="h-11" onClick={() => onEdit("start")}>
            Edit starting position
          </Button>
          <Button className="h-11" onClick={() => onEdit("current")}>
            Edit current position
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function Small({ icon, children, ...props }: { icon: ReactNode; children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <Button size="sm" className="h-11 w-full justify-start px-3 lg:h-9" {...props}>
      {icon}
      {children}
    </Button>
  );
}
