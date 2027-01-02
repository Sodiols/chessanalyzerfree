"use client";
import { ArrowLeft, ArrowLeftRight, Bookmark, Columns2, Download, Flag, Grid2x2, Handshake, RotateCcw, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MoveInput } from "@/components/board";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/form";
import { Notice } from "@/components/ui/state";
import { opposite, type Side } from "@/domain/game";
import { EngineProblem, HintButton, LastMove, LineGraph, LineSummary, NextMoves, PlayBoard } from "@/features/studio/components/play-parts";
import { TreeMoves } from "@/features/studio/components/tree-moves";
import { levelOf, LEVELS, saveLevel, type LevelId } from "@/features/studio/engine/levels";
import { STANDARD_LIVE } from "@/features/studio/engine/use-live";
import { resigned } from "@/features/studio/gameplay/tree";
import { usePlay, type Play, type PlayAction } from "@/features/studio/gameplay/use-play";
import { usePractice } from "@/features/studio/gameplay/use-practice";
import type { LocalStore } from "@/features/storage/store";
import { messageOf } from "@/lib/utils";
import { GOAL, KINDS } from "./challenges";
import { exportContinuation } from "./export";
import { NameDialog } from "./name-dialog";
import { again, MODES, startMove, title, type Continuation, type Help, type Setup } from "./record";
import { ResultPanel } from "./result-panel";

const SETTINGS = { ...STANDARD_LIVE, lines: 3 };
const SIDE = { w: "White", b: "Black" } as const;
/** The analyzer as it was left. */
export const backLink = ({ original, back }: Continuation) => `/analyzer?game=${encodeURIComponent(original.gameId)}&ply=${back.ply}&side=${back.side}${back.tab ? `&tab=${back.tab}` : ""}${back.scroll ? `&scroll=${Math.round(back.scroll)}` : ""}`;

/** One continued game. Every move, every kind of help and the result are stored as they happen. */
export function Session({ record, store, hasOriginal }: { record: Continuation; store: LocalStore; hasOriginal: boolean }) {
  const router = useRouter();
  const play = usePlay(record.tree, record.at, record.end);
  const [setup, setSetup] = useState<Setup & { switched: boolean }>({ mode: record.mode, player: record.player, level: record.level, switched: record.switched });
  const [help, setHelp] = useState<Help>(record.help);
  const [name, setName] = useState(record.name);
  const [orientation, setOrientation] = useState<Side>(record.player ?? record.back.side);
  const [evaluate, setEvaluate] = useState(false);
  const [lines, setLines] = useState(false);
  const [judging, setJudging] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState("");
  const { mode, player } = setup;
  const real = mode === "real";
  const free = mode === "free";
  const over = play.over;
  // The result arrives after the last piece has landed.
  const finished = !!over && !free;
  const showing = { evaluate: reviewing || (!real && (evaluate || lines)), lines: reviewing || (!real && lines), judging: reviewing || (!real && judging) };
  /** Nobody answers any more while the finished game is looked through. */
  const opponent = reviewing ? null : player;

  const { dispatch } = play;
  /** Taking a move back is help, so it is counted. */
  const act = useCallback(
    (a: PlayAction) => {
      if (a.type === "undo" && player) setHelp((h) => ({ ...h, takebacks: h.takebacks + 1 }));
      dispatch(a);
    },
    [dispatch, player],
  );
  const board: Play = { ...play, dispatch: act };
  const practice = usePractice({ play, store, player: opponent, level: setup.level, evaluate: showing.evaluate, feedback: showing.judging, settings: showing.lines ? SETTINGS : undefined });
  const helped = {
    ...practice,
    hint: {
      ...practice.hint,
      ask: () => {
        setHelp((h) => (practice.hint.piece ? { ...h, revealed: h.revealed + 1 } : { ...h, hints: h.hints + 1 }));
        return practice.hint.ask();
      },
    },
  };

  const current = useMemo((): Continuation => ({ ...record, ...setup, name, help, tree: play.tree, at: play.at, end: play.end, result: over }), [record, setup, name, help, play.tree, play.at, play.end, over]);
  const saved = useRef(current);
  useEffect(() => {
    if (saved.current === current) return;
    saved.current = current;
    void store.put("continuations", { ...current, updatedAt: new Date().toISOString() }).then(
      () => setError(""),
      (e) => setError(`This game could not be saved. ${messageOf(e)}`),
    );
  }, [current, store]);

  const flip = useCallback(() => setOrientation(opposite), []);
  const use = (key: "evaluation" | "lines" | "feedback", set: (on: boolean) => void) => (on: boolean) => {
    set(on);
    if (on && player && !over) setHelp((h) => ({ ...h, [key]: true }));
  };
  const next = async (change: Partial<Setup> = {}) => {
    const fresh = again(current, change);
    try {
      await store.put("continuations", fresh);
      router.push(`/continue?id=${fresh.id}`);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  /** A start without a move leaves nothing worth keeping. */
  const leave = () => {
    if (!play.tree.nodes.length) void store.remove("continuations", record.id).catch(() => {});
  };
  const live = !!opponent && play.at !== play.tip;
  const yours = !!opponent && !over && !practice.computer.thinking && !live;
  const heading = reviewing ? "Your continuation" : MODES[mode];

  return (
    <div className="studio pt-2 pb-10 lg:pt-4">
      <div data-area="head" className="pb-2">
        <h1 className="text-lg xl:text-xl">{heading}</h1>
        <p className="break-words text-soft">
          {title(record)}, from move {startMove(record)}
        </p>
        {opponent && (
          <p className="text-soft">
            {levelOf(setup.level).name}, you are {SIDE[opponent]}
          </p>
        )}
      </div>
      <div data-area="board">
        <PlayBoard play={board} practice={helped} orientation={orientation} flip={flip} evaluate={showing.evaluate} lines={showing.lines} player={opponent} rewind={!real || reviewing} label={heading} />
      </div>
      <div data-area="side" className="flex flex-col gap-4 pt-4 lg:max-h-[calc(100dvh-5.5rem)] lg:min-h-[32rem] xl:pt-9">
        {error && <Notice tone="error">{error}</Notice>}
        {finished && !reviewing ? (
          <ResultPanel
            record={current}
            store={store}
            onReview={() => setReviewing(true)}
            onAgain={() => void next()}
            onHarder={setup.level < LEVELS.length ? () => (saveLevel((setup.level + 1) as LevelId), void next({ level: setup.level + 1 })) : undefined}
          />
        ) : (
          <>
            {record.challenge && !reviewing && (
              <div className="border-l-2 border-emerald pl-3">
                <p className="font-semibold">{KINDS[record.challenge.kind].text}</p>
                <p>{GOAL[KINDS[record.challenge.kind].goal]}</p>
              </div>
            )}
            {reviewing && (
              <Button onClick={() => setReviewing(false)} className="h-11 w-full lg:h-10">
                <ArrowLeft aria-hidden /> Back to the result
              </Button>
            )}
            {practice.computer.error && <EngineProblem message={practice.computer.error} retry={practice.computer.retry} />}
            {opponent && !over && (
              <p role="status" className="text-lg font-semibold">
                {live ? "You are looking at an earlier move" : practice.computer.thinking ? "The computer’s turn" : "Your move"}
              </p>
            )}
            {live && (
              <Button onClick={() => dispatch({ type: "go", id: play.tip })} className="h-11 w-full lg:h-10">
                Back to the game
              </Button>
            )}
            <LastMove play={play} practice={practice} on={showing.judging} />
            {showing.lines && <NextMoves play={play} live={practice.live} on depth={SETTINGS.depth} />}
            {practice.move && <MoveInput fen={play.spot.fen} onMove={practice.move} />}
            {mode === "assisted" && opponent && !over && (
              <div className="grid grid-cols-2 gap-2">
                <HintButton practice={helped} disabled={!yours} />
                <Button disabled={!play.past.some((s) => s.at !== play.at) || live} onClick={() => act({ type: "undo", until: opponent })} className="h-11 w-full lg:h-10">
                  <Undo2 aria-hidden /> Retry last decision
                </Button>
              </div>
            )}
            <div className="flex flex-col rounded-md bg-panel max-lg:max-h-96 lg:min-h-36 lg:flex-1">
              <TreeMoves play={board} markOf={practice.feedback.markOf} fixed={!!opponent} className="lg:flex-1" empty={free ? "Play a move for either side. Step back and play another one to compare them." : "Your game appears here. Every move is kept as you play."} />
            </div>
            {showing.judging && (reviewing || free) && <LineGraph play={play} feedback={practice.feedback} />}
          </>
        )}
      </div>
      <div data-area="setup" className="space-y-5 pt-6 xl:pt-2">
        {!real && !reviewing && !finished && (
          <div>
            <Checkbox label="Show evaluation" checked={evaluate} onChange={(e) => use("evaluation", setEvaluate)(e.target.checked)} />
            <Checkbox label="Show best moves" hint="Three lines and arrows on the board" checked={lines} onChange={(e) => use("lines", setLines)(e.target.checked)} />
            <Checkbox label="Judge my moves" checked={judging} onChange={(e) => use("feedback", setJudging)(e.target.checked)} />
          </div>
        )}
        {reviewing && <LineSummary play={play} feedback={practice.feedback} />}
        <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
          {!over && play.spot.claim && !live && (!opponent || yours) && (
            <Act icon={<Handshake aria-hidden />} onClick={() => dispatch({ type: "end", ending: { result: "1/2-1/2", by: play.spot.claim! } })}>
              Claim a draw
            </Act>
          )}
          {opponent && !over && (
            <>
              <Act icon={<Flag aria-hidden />} onClick={() => dispatch({ type: "end", ending: resigned(opponent) })}>
                Resign
              </Act>
              <Act
                icon={<ArrowLeftRight aria-hidden />}
                onClick={() => {
                  setSetup({ ...setup, player: opposite(opponent), switched: setup.switched || play.tip > 0 });
                  setOrientation(opposite(opponent));
                }}
              >
                Switch sides
              </Act>
            </>
          )}
          {!over && play.tip > 0 && (
            <Act icon={<RotateCcw aria-hidden />} onClick={() => dispatch({ type: "restart" })}>
              Restart from here
            </Act>
          )}
          <Act icon={<Bookmark aria-hidden />} onClick={() => setNaming(true)}>
            {name ? "Change the name" : "Save continuation"}
          </Act>
          {reviewing && (
            <Act icon={<Columns2 aria-hidden />} href={`/continue/compare?id=${record.id}`}>
              Compare both games
            </Act>
          )}
          <Act icon={<Download aria-hidden />} disabled={!play.tip} onClick={() => exportContinuation(current)}>
            Download PGN
          </Act>
          <Act icon={<Grid2x2 aria-hidden />} href={`/studio?fen=${encodeURIComponent(play.spot.fen)}&side=${orientation}`}>
            Open in Position Studio
          </Act>
          {hasOriginal ? (
            <Act icon={<ArrowLeft aria-hidden />} href={backLink(record)} onClick={leave}>
              Return to original game
            </Act>
          ) : (
            <p className="col-span-full text-sm text-soft">The original game was deleted. This continuation keeps its own copy of the moves.</p>
          )}
        </div>
        {name && <p className="text-sm break-words text-soft">Saved as “{name}”</p>}
      </div>
      {naming && <NameDialog initial={name} onClose={() => setNaming(false)} onSave={(n) => (setName(n), setNaming(false))} />}
    </div>
  );
}

function Act({ icon, children, href, disabled, onClick }: { icon: ReactNode; children: ReactNode; href?: string; disabled?: boolean; onClick?: () => void }) {
  const className = "h-11 w-full justify-start px-3 text-left whitespace-normal lg:h-9";
  return href ? (
    <Button size="sm" asChild className={className}>
      <Link href={href} onClick={onClick}>
        {icon} {children}
      </Link>
    </Button>
  ) : (
    <Button size="sm" disabled={disabled} onClick={onClick} className={className}>
      {icon} {children}
    </Button>
  );
}
