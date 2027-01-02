"use client";
import { ArrowUpDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Lightbulb, Redo2, Undo2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, type ReactNode } from "react";
import { Board, type BoardArrow } from "@/components/board";
import { Button } from "@/components/ui/button";
import { Notice, Progress } from "@/components/ui/state";
import { describePosition, formatScore } from "@/domain/evaluation";
import { explainMove, LABEL_TEXT } from "@/domain/explain";
import { formatLine, lineToSan, type Side } from "@/domain/game";
import { EvalBar } from "@/features/analysis/eval-bar";
import { LABEL_LOOK, MoveMark, withoutLabel } from "@/features/analysis/labels";
import { Summary } from "@/features/analysis/summary";
import { MuteButton } from "@/features/sound/mute-button";
import { cn } from "@/lib/utils";
import type { Feedback } from "../engine/use-feedback";
import type { Live } from "../engine/use-live";
import { lineGame, pathTo, tipOf } from "../gameplay/tree";
import { turnAt, type Play } from "../gameplay/use-play";
import type { Practice } from "../gameplay/use-practice";
import { TurnLine } from "./turn-line";

const EvalGraph = dynamic(() => import("@/features/analysis/eval-graph"), { ssr: false, loading: () => <div className="h-31" /> });

type BoardProps = { play: Play; practice: Practice; orientation: Side; flip: () => void; evaluate: boolean; lines: boolean; label: string; /** Against the computer a step back includes its answer. */ player: Side | null; /** False where a move stands once it is made. */ rewind?: boolean; children?: ReactNode };

/** The board of every played game, with the controls below it. */
export function PlayBoard({ play, practice, orientation, flip, evaluate, lines, label, player, rewind = true, children }: BoardProps) {
  const { spot, dispatch } = play;
  const { live, hint, badge, move, computer } = practice;
  const arrows = useMemo<BoardArrow[]>(() => {
    if (hint.move) return [{ from: hint.move.slice(0, 2), to: hint.move.slice(2, 4), tone: "best" }];
    if (!lines || !live.value) return [];
    const firsts = live.value.lines.slice(0, 3).map((l) => l.pv[0].slice(0, 4));
    // The best one is drawn last, so it lies on top.
    return [...new Set(firsts)].map((m, i): BoardArrow => ({ from: m.slice(0, 2), to: m.slice(2), tone: i ? "other" : "best" })).reverse();
  }, [hint.move, lines, live.value]);
  useKeys(play, flip);
  const own = player ? { until: player } : {};
  const mine = (saved: Play["past"]) => saved.length > 0 && (!player || saved.some((s) => turnAt(s.tree, s.at) === player));
  type Item = [string, string, ReactNode, () => void, boolean?];
  const back: Item[] = [
    ["Undo move", player ? "Take back your last move" : "Undo the last move", <Undo2 key="i" />, () => dispatch({ type: "undo", ...own }), !mine(play.past)],
    ["Redo move", "Put it back", <Redo2 key="i" />, () => dispatch({ type: "redo", ...own }), !play.future.length],
  ];
  const items: Item[] = [
    ["First position", "First position (Home)", <ChevronFirst key="i" />, () => dispatch({ type: "edge", end: false })],
    ["Previous move", "Previous move (Left arrow)", <ChevronLeft key="i" />, () => dispatch({ type: "step", by: -1 })],
    ["Next move", "Next move (Right arrow)", <ChevronRight key="i" />, () => dispatch({ type: "step", by: 1 })],
    ["Last position", "Last position (End)", <ChevronLast key="i" />, () => dispatch({ type: "edge", end: true })],
    ...(rewind ? back : []),
    ["Flip board", "Flip board (F)", <ArrowUpDown key="i" />, flip],
  ];
  return (
    <div className="board-fit">
      <TurnLine turn={spot.turn} over={!!spot.ending || (!!play.over && play.at === play.tip)} note={spot.inCheck && !spot.ending ? "in check" : undefined}>
        {computer.thinking && (
          <span role="status" className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 animate-pulse rounded-full bg-emerald" /> Computer is thinking
          </span>
        )}
        {children}
      </TurnLine>
      <div className="flex gap-1.5">
        {evaluate && <EvalBar value={live.value ?? practice.mark?.value} orientation={orientation} />}
        <div className="min-w-0 flex-1">
          <Board fen={spot.fen} orientation={orientation} lastMove={spot.lastMove} arrows={arrows} highlight={hint.piece} badge={badge} onMove={move} label={label} />
        </div>
      </div>
      <div role="group" aria-label="Game controls" className={cn("mt-2 grid gap-1.5", rewind ? "grid-cols-4 sm:grid-cols-8" : "grid-cols-6")}>
        {items.map(([name, title, icon, action, disabled]) => (
          <Button key={name} aria-label={name} title={title} onClick={action} disabled={disabled} className="h-11 w-full px-0 lg:h-10">
            {icon}
          </Button>
        ))}
        <MuteButton className="h-11 w-full px-0 lg:h-10" />
      </div>
    </div>
  );
}
const IGNORED = "input, textarea, select, [contenteditable=true], [role=tablist], [role=dialog]";
function useKeys({ dispatch }: Play, flip: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || (e.target as Element | null)?.closest?.(IGNORED) || document.querySelector("[role=dialog]")) return;
      if (e.ctrlKey || e.metaKey) return;
      const action = {
        ArrowLeft: () => dispatch({ type: "step", by: -1 }),
        ArrowRight: () => dispatch({ type: "step", by: 1, quick: e.repeat }),
        Home: () => dispatch({ type: "edge", end: false }),
        End: () => dispatch({ type: "edge", end: true }),
        f: flip,
      }[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch, flip]);
}

/** What was played. It looks back and never says what to do next. */
export function LastMove({ play, practice, on }: { play: Play; practice: Practice; on: boolean }) {
  const { mark, feedback } = practice;
  const move = useMemo(() => (play.at ? lineGame(play.tree, play.at).moves.at(-1)! : null), [play.tree, play.at]);
  if (!on) return null;
  const label = mark?.assessment.label;
  const shared = feedback.progress;
  return (
    <section aria-label="The move played" className="min-h-19">
      <div className="flex items-start gap-3" aria-live="polite">
        {label && <MoveMark label={label} className="size-9" />}
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-baseline gap-x-2 text-lg">
            <span className="figures">{move ? `${move.moveNumber}${move.side === "w" ? "." : "..."} ${move.san}` : "Before the first move"}</span>
            {label && <span className={cn("text-base", LABEL_LOOK[label].tone)}>{LABEL_TEXT[label].name}</span>}
          </h2>
          <p className={cn(!mark && "text-soft")}>{!move ? "Every move you play gets its verdict here." : mark ? withoutLabel(explainMove(move, mark.fenBefore, mark.assessment).headline, label) : feedback.running ? "Comparing it with the alternatives." : ""}</p>
        </div>
      </div>
      {feedback.running && shared && (
        <div className="mt-2">
          <Progress label="Checking the moves" value={(shared.done / shared.total + (shared.stage === "verifying" ? 1 : 0)) / 2} />
        </div>
      )}
      {feedback.error && <EngineProblem message={feedback.error} retry={feedback.retry} />}
    </section>
  );
}

/** What could be played now. Kept apart from the verdict on the last move. */
export function NextMoves({ play, live, on, depth }: { play: Play; live: Live; on: boolean; depth: number }) {
  const { spot, dispatch } = play;
  const lines = live.value?.lines ?? [];
  return (
    <section aria-label="Best moves now" className="border-t border-line pt-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base">{spot.ending ? "The game is over" : `Best moves for ${spot.turn === "w" ? "White" : "Black"}`}</h2>
        {on && !spot.ending && live.value && (
          <span className="figures text-sm text-soft">
            Depth {live.value.depth}
            {live.searching && ` of ${depth}`}
          </span>
        )}
      </div>
      {spot.ending ? (
        <p className="mt-1 text-soft">{live.value?.terminal ? `${describePosition(live.value)}.` : "Drawn by rule."} There is no next move.</p>
      ) : !on ? (
        <p className="mt-1 text-soft">The engine is off.</p>
      ) : (
        <>
          {live.searching && (
            <div className="mt-2">
              <Progress label="Engine depth" value={Math.min(1, (live.value?.depth ?? 0) / depth)} />
            </div>
          )}
          {lines.length > 0 && <p className="mt-2 font-medium">{describePosition(live.value)}</p>}
          <ol className="mt-1">
            {lines.map((l) => (
              <li key={l.rank} className="grid grid-cols-[3.75rem_1fr] items-center gap-2">
                <span className="figures font-semibold">{formatScore(l.score)}</span>
                <button type="button" onClick={() => dispatch({ type: "line", moves: l.pv.slice(0, 10) })} className="figures relative h-11 truncate text-left hover:text-emerald lg:h-8">
                  {formatLine(spot.fen, l.pv.slice(0, 10))}
                  <span className="sr-only">. Play {lineToSan(spot.fen, l.pv)[0]} on the board</span>
                </button>
              </li>
            ))}
          </ol>
          {!lines.length && !live.error && <p className="mt-2 text-soft">Starting the engine…</p>}
          {lines.length > 0 && <p className="mt-1 text-sm text-soft">Scores are from White’s side.</p>}
        </>
      )}
      {live.error && <EngineProblem message={live.error} retry={live.retry} />}
    </section>
  );
}

export const EngineProblem = ({ message, retry }: { message: string; retry: () => void }) => (
  <Notice
    tone="error"
    className="mt-2"
    action={
      <Button size="sm" onClick={retry}>
        Try again
      </Button>
    }
  >
    {message}
  </Notice>
);

export function HintButton({ practice, disabled, className }: { practice: Practice; disabled?: boolean; className?: string }) {
  const { hint } = practice;
  return (
    <div className={className}>
      <Button disabled={disabled || hint.busy || !!hint.move} onClick={() => void hint.ask()} className="h-11 w-full lg:h-10">
        <Lightbulb aria-hidden /> {hint.busy ? "Looking for a hint" : hint.piece ? "Show the move" : "Hint"}
      </Button>
      <p role="status" className={cn("text-sm text-soft", (hint.piece || hint.move || hint.error) && "mt-1")}>
        {hint.error ?? (hint.move ? "The arrow shows the best move." : hint.piece ? `Look at the piece on ${hint.piece}.` : "")}
      </p>
    </div>
  );
}

/** The whole line on the board at a glance, once every move in it has been judged. */
function useReview(play: Play, feedback: Feedback) {
  const { tree, at } = play;
  const end = tipOf(tree, at);
  const line = useMemo(() => pathTo(tree, end), [tree, end]);
  const game = useMemo(() => lineGame(tree, end), [tree, end]);
  const marks = line.map(feedback.markOf);
  return line.length < 2 || marks.some((m) => !m) ? null : { line, game, assessments: marks.map((m) => m!.assessment), evals: [feedback.start, ...marks.map((m) => m!.value)] };
}
export function LineGraph({ play, feedback }: { play: Play; feedback: Feedback }) {
  const review = useReview(play, feedback);
  if (!review) return null;
  const { line, game, evals, assessments } = review;
  return <EvalGraph game={game} evals={evals} assessments={assessments} ply={line.indexOf(play.at) + 1} onSelect={(ply) => play.dispatch({ type: "go", id: ply ? line[ply - 1] : 0 })} />;
}
export function LineSummary({ play, feedback }: { play: Play; feedback: Feedback }) {
  const review = useReview(play, feedback);
  return review && <Summary game={review.game} assessments={review.assessments} />;
}
