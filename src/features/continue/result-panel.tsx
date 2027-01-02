"use client";
import { Columns2, RotateCcw, Search, TrendingUp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/state";
import type { Side } from "@/domain/game";
import { EngineProblem } from "@/features/studio/components/play-parts";
import { levelOf } from "@/features/studio/engine/levels";
import { endingText } from "@/features/studio/gameplay/tree";
import type { LocalStore } from "@/features/storage/store";
import { cn } from "@/lib/utils";
import { succeeded } from "./challenges";
import { headline, numbersAfter, resultWord, type Numbers } from "./compare";
import { startMove, wasHelped, type Continuation, type Help } from "./record";
import { useComparison } from "./use-comparison";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function helpText(h: Help): string {
  if (!wasHelped(h)) return "No help used.";
  const parts = [h.hints && count(h.hints, "hint"), h.revealed && `${count(h.revealed, "best move")} shown`, h.takebacks && `${count(h.takebacks, "move")} taken back`, h.evaluation && "evaluation shown", h.lines && "best moves shown", h.feedback && "moves judged while playing"].filter(Boolean);
  return `Help used: ${parts.join(", ")}.`;
}

/** What came of it, next to what happened in the game. All numbers come from the same analysis of both. */
export function ResultPanel({ record, store, onReview, onAgain, onHarder }: { record: Continuation; store: LocalStore; onReview: () => void; onAgain: () => void; onHarder?: () => void }) {
  const fair = !!record.player && !record.switched;
  const side: Side = record.player ?? "w";
  const comparison = useComparison(record, store, fair);
  const { pair, original, mine, progress, error, retry } = comparison;
  const now = mine && numbersAfter(mine.assessments, pair.branch, side);
  const then = original && numbersAfter(original.assessments, pair.branch, side);
  const reached = succeeded(record);
  return (
    <section aria-label="Result" className="space-y-4">
      <div role="status">
        <h2 className="text-2xl">{headline(record)}</h2>
        <p className="mt-1">{endingText(record.result!)}.</p>
        {reached !== null && <p className={cn("mt-1 font-semibold", reached ? "text-emerald" : "text-soft")}>{reached ? "Challenge met." : "Challenge not met yet."}</p>}
      </div>
      {fair ? (
        <>
          <Table record={record} side={side} then={then} now={now} />
          {!(now && then) && !error && (
            <div className="space-y-1.5">
              <p className="text-sm text-soft">Comparing your decisions in both games</p>
              <Progress label="Comparing both games" value={progress} />
            </div>
          )}
          {error && <EngineProblem message={error} retry={retry} />}
          <p className="text-sm text-soft">
            You played Stockfish at {levelOf(record.level).name}, not your opponent from the game, so this shows your own decisions and not what would have happened. {helpText(record.help)}
          </p>
        </>
      ) : (
        <p className="text-soft">You played both sides of this one, so there is no fair comparison with your own game.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="primary" onClick={onReview} className="col-span-2 h-11 lg:h-10">
          <Search aria-hidden /> Analyze my continuation
        </Button>
        <Button asChild className="col-span-2 h-11 lg:h-10">
          <Link href={`/continue/compare?id=${record.id}`}>
            <Columns2 aria-hidden /> Compare both games
          </Link>
        </Button>
        <Button onClick={onAgain} className={cn("h-11 lg:h-10", !(onHarder && record.player) && "col-span-2")}>
          <RotateCcw aria-hidden /> Try again
        </Button>
        {onHarder && record.player && (
          <Button onClick={onHarder} title={`Next: ${levelOf(record.level + 1).name}`} className="h-11 lg:h-10">
            <TrendingUp aria-hidden /> Increase difficulty
          </Button>
        )}
      </div>
    </section>
  );
}

function Table({ record, side, then, now }: { record: Continuation; side: Side; then?: Numbers; now?: Numbers }) {
  const waiting = <span className="text-soft">…</span>;
  const cell = (n: Numbers | undefined, show: (n: Numbers) => ReactNode) => (n ? show(n) : waiting);
  const few = <span className="text-sm font-normal text-soft">Too few moves</span>;
  const rows: [string, ReactNode, ReactNode][] = [
    ["Result", resultWord(record.original.result, side), resultWord(record.result!.result, side)],
    ["Accuracy", cell(then, (n) => n.accuracy?.toFixed(1) ?? few), cell(now, (n) => n.accuracy?.toFixed(1) ?? few)],
    ["Mistakes", cell(then, (n) => n.mistakes), cell(now, (n) => n.mistakes)],
    ["Blunders", cell(then, (n) => n.blunders), cell(now, (n) => n.blunders)],
    ["Your moves", cell(then, (n) => n.moves), cell(now, (n) => n.moves)],
  ];
  return (
    <table className="figures w-full">
      <caption className="pb-1 text-left text-sm text-soft">Your decisions as {side === "w" ? "White" : "Black"}, from move {startMove(record)} on</caption>
      <thead>
        <tr className="border-b border-line text-sm">
          <td />
          <th scope="col" className="py-1.5 pl-3 text-right font-normal text-soft">
            Original game
          </th>
          <th scope="col" className="py-1.5 pl-3 text-right font-semibold">
            Your continuation
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, a, b], i) => (
          <tr key={name} className="border-b border-line/60">
            <th scope="row" className="py-1.5 text-left font-normal">
              {name}
            </th>
            <td className="py-1.5 pl-3 text-right">{a}</td>
            <td className={cn("py-1.5 pl-3 text-right font-semibold", i === 0 && "text-lg")}>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
