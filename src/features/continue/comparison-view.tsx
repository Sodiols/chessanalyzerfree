"use client";
import { ArrowLeft, ArrowUpDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Link2, Link2Off } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Board } from "@/components/board";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/state";
import { describePosition, shortPosition } from "@/domain/evaluation";
import { explainMove, LABEL_TEXT } from "@/domain/explain";
import { opposite, type Game, type Side } from "@/domain/game";
import { evalAt, type GameAnalysis } from "@/features/analysis/analyze-game";
import { EvalBar } from "@/features/analysis/eval-bar";
import { LABEL_LOOK, MoveMark, withoutLabel } from "@/features/analysis/labels";
import { MuteButton } from "@/features/sound/mute-button";
import { sounds } from "@/features/sound/manager";
import { pieceSound, plan } from "@/features/sound/plan";
import { EngineProblem } from "@/features/studio/components/play-parts";
import { Segments } from "@/features/studio/components/segments";
import type { LocalStore } from "@/features/storage/store";
import { useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { backLink } from "./session";
import { headline, resultWord } from "./compare";
import { startMove, title, type Continuation } from "./record";
import { useComparison } from "./use-comparison";

const Graph = dynamic(() => import("./comparison-graph"), { ssr: false, loading: () => <div className="h-44" /> });
type Which = "original" | "mine";
type Row = { game: Game; fens: string[]; analysis?: GameAnalysis; last: number };
const number = (m: Game["moves"][number]) => `${m.moveNumber}${m.side === "w" ? "." : "..."} ${m.san}`;

/** Two games that share their first moves, step by step from where play began. */
export function ComparisonView({ record, store, hasOriginal }: { record: Continuation; store: LocalStore; hasOriginal: boolean }) {
  const { pair, original, mine, progress, error, retry } = useComparison(record, store, true);
  const wide = useMedia("(min-width: 768px)");
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const side: Side = record.player ?? record.original.playerSide ?? "w";
  const [orientation, setOrientation] = useState<Side>(side);
  const [steps, setSteps] = useState<Record<Which, number>>({ original: 0, mine: 0 });
  const [linked, setLinked] = useState(true);
  const [shown, setShown] = useState<Which>("mine");
  const [cue, setCue] = useState(0);
  const { branch, parted } = pair;
  const rows: Record<Which, Row> = useMemo(
    () => ({
      original: { game: pair.original, fens: pair.originalFens, analysis: original, last: pair.original.moves.length - branch },
      mine: { game: pair.mine, fens: pair.mineFens, analysis: mine, last: pair.mine.moves.length - branch },
    }),
    [pair, branch, original, mine],
  );

  /** Together both games move by the same number of half-moves. The shorter one waits in its last position. */
  const go = useCallback(
    (to: (at: number) => number, which?: Which) => {
      const next = { ...steps };
      for (const key of which ? [which] : (["original", "mine"] as const)) next[key] = Math.max(0, Math.min(which ? rows[key].last : pair.steps, to(next[key])));
      const heard: Which = which ?? (wide ? "mine" : shown);
      const from = Math.min(steps[heard], rows[heard].last);
      const at = Math.min(next[heard], rows[heard].last);
      const move = rows[heard].game.moves[branch + at - 1];
      if (at === from + 1 && move) sounds.play(plan({ piece: pieceSound(rows[heard].fens[branch + at - 1], move.uci), label: rows[heard].analysis?.assessments[branch + at - 1]?.label ?? undefined, landed: false, still }));
      setSteps(next);
      if (at > from) setCue((n) => n + 1);
    },
    [steps, rows, pair.steps, wide, shown, branch, still],
  );
  useEffect(() => {
    sounds.prepare("board", "marks");
    return sounds.cancel;
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element | null)?.closest?.("input, select, textarea, [role=dialog]")) return;
      const action = { ArrowLeft: () => go((n) => n - 1), ArrowRight: () => go((n) => n + 1), Home: () => go(() => 0), End: () => go(() => pair.steps), f: () => setOrientation(opposite) }[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, pair.steps]);

  const names: Record<Which, string> = { original: "Original game", mine: "Your continuation" };
  const column = (which: Which) => {
    const row = rows[which];
    const step = Math.min(steps[which], row.last);
    const ply = branch + step;
    const a = step > 0 ? row.analysis?.assessments[ply - 1] : undefined;
    const move = step > 0 ? row.game.moves[ply - 1] : undefined;
    const value = evalAt(row.analysis ?? null, ply);
    const done = step === row.last;
    const e = move && a && explainMove(move, row.fens[ply - 1], a);
    return (
      <section key={which} aria-label={names[which]} className={cn("min-w-0", !wide && shown !== which && "hidden")}>
        <div className="flex h-9 items-baseline justify-between gap-2">
          {wide && <h2 className="text-lg">{names[which]}</h2>}
          <p className={cn("figures text-soft", done && "font-semibold text-ink")}>{done ? `Ended ${row.game.result === "*" ? "without a result" : row.game.result}` : `${step} of ${row.last} half-moves`}</p>
        </div>
        <div className="flex gap-1.5">
          <EvalBar value={value} orientation={orientation} />
          <div className="min-w-0 flex-1">
            <Board fen={row.fens[ply]} orientation={orientation} lastMove={row.game.moves[ply - 1]?.uci} badge={{ label: a?.label ?? undefined, cue }} label={names[which]} />
          </div>
        </div>
        <div className="mt-2 flex min-h-24 items-start gap-3" aria-live="polite">
          {a?.label && <MoveMark label={a.label} className="size-8" />}
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-base">
              <span className="figures">{move ? number(move) : "Where play began"}</span>
              {a?.label && <span className={LABEL_LOOK[a.label].tone}>{LABEL_TEXT[a.label].name}</span>}
              {parted !== null && step === parted && <span className="text-sm font-normal text-inaccuracy">The games part here</span>}
            </h3>
            {e && <p>{withoutLabel(e.headline, a.label)}</p>}
            {e?.points[0] && <p className="text-sm text-soft">{e.points[0]}</p>}
            {value && <p className="text-sm text-soft">{describePosition(value)}</p>}
          </div>
        </div>
        {!linked && wide && <Steps label={`${names[which]}, moves`} at={step} last={row.last} go={(to) => go(to, which)} />}
      </section>
    );
  };
  const at = Math.max(Math.min(steps.original, pair.steps), Math.min(steps.mine, pair.steps));
  const focus = wide ? at : steps[shown];

  return (
    <div className="pt-3 pb-10 lg:pt-5">
      <header className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h1 className="text-xl">{record.result ? headline(record) : "Both games side by side"}</h1>
          <p className="break-words text-soft">
            {title(record)}, from move {startMove(record)}
            {record.player && !record.switched && record.result && `. As ${side === "w" ? "White" : "Black"}: ${resultWord(record.original.result, side).toLowerCase()} in the game, ${resultWord(record.result.result, side).toLowerCase()} now`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" asChild className="max-lg:h-11">
            <Link href={`/continue?id=${record.id}`}>
              <ArrowLeft aria-hidden /> {record.result ? "Back to the result" : "Back to playing"}
            </Link>
          </Button>
          {hasOriginal && (
            <Button size="sm" asChild className="max-lg:h-11">
              <Link href={backLink(record)}>Return to original game</Link>
            </Button>
          )}
        </div>
      </header>
      {error && <EngineProblem message={error} retry={retry} />}
      {!(original && mine) && !error && (
        <div className="mb-3 max-w-md space-y-1.5">
          <p className="text-sm text-soft">Analyzing both games with the same settings</p>
          <Progress label="Analyzing both games" value={progress} />
        </div>
      )}
      {!wide && (
        <Segments
          label="Game on the board"
          hideLabel
          value={shown}
          options={[["original", "Original"], ["mine", "My continuation"]]}
          onChange={(which) => {
            // Same step in the other game.
            setSteps((s) => ({ ...s, [which]: s[shown] }));
            setShown(which);
          }}
        />
      )}
      <div className="grid gap-x-8 gap-y-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="compare-boards">
          <div className={cn(wide && "grid grid-cols-2 gap-6")}>
            {column("original")}
            {column("mine")}
          </div>
          <div className="mt-2 flex gap-1.5">
            <div className="flex-1">{(linked || !wide) && <Steps label="Both games" at={focus} last={pair.steps} go={(to) => go(to)} />}</div>
            {wide && (
              <Button
                aria-pressed={linked}
                title={linked ? "Move through each game on its own" : "Move through both games together"}
                onClick={() => {
                  if (!linked) setSteps({ original: at, mine: at });
                  setLinked(!linked);
                }}
              >
                {linked ? <Link2 aria-hidden /> : <Link2Off aria-hidden />} {linked ? "Together" : "Separate"}
              </Button>
            )}
            <Button aria-label="Flip boards" title="Flip boards (F)" onClick={() => setOrientation(opposite)} className="h-11 px-3 lg:h-10">
              <ArrowUpDown />
            </Button>
            <MuteButton className="h-11 px-3 lg:h-10" />
          </div>
        </div>
        <div className="grid items-start gap-x-8 gap-y-5 md:max-xl:grid-cols-2 xl:content-start">
          <Graph rows={rows} branch={branch} steps={pair.steps} parted={parted} at={focus} onSelect={(n) => go(() => n)} />
          <Sheet rows={rows} branch={branch} steps={pair.steps} parted={parted} at={focus} onSelect={(n) => go(() => n)} />
        </div>
      </div>
    </div>
  );
}

function Steps({ label, at, last, go }: { label: string; at: number; last: number; go: (to: (at: number) => number) => void }) {
  const items: [string, ReactNode, (n: number) => number, boolean][] = [
    ["First position", <ChevronFirst key="i" />, () => 0, at <= 0],
    ["Previous move", <ChevronLeft key="i" />, (n) => n - 1, at <= 0],
    ["Next move", <ChevronRight key="i" />, (n) => n + 1, at >= last],
    ["Last position", <ChevronLast key="i" />, () => last, at >= last],
  ];
  return (
    <div role="group" aria-label={label} className="grid grid-cols-4 gap-1.5">
      {items.map(([name, icon, to, off]) => (
        <Button key={name} aria-label={name} title={name} disabled={off} onClick={() => go(to)} className="h-11 w-full px-0 lg:h-10">
          {icon}
        </Button>
      ))}
    </div>
  );
}

/** The moves of both games on one line for each step. */
function Sheet({ rows, branch, steps, parted, at, onSelect }: { rows: Record<Which, Row>; branch: number; steps: number; parted: number | null; at: number; onSelect: (step: number) => void }) {
  const cell = (which: Which, step: number) => {
    const { game, analysis } = rows[which];
    const move = game.moves[branch + step - 1];
    const label = analysis?.assessments[branch + step - 1]?.label;
    const value = evalAt(analysis ?? null, branch + step);
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        {move ? (
          <>
            <span className="font-medium">{number(move)}</span>
            {label && <MoveMark label={label} />}
            {label && <span className="sr-only">{LABEL_TEXT[label].name}</span>}
            {value && <span className="ml-auto text-xs opacity-75">{shortPosition(value)}</span>}
          </>
        ) : (
          <span className="opacity-60">{step === game.moves.length - branch + 1 ? `Ended ${game.result}` : ""}</span>
        )}
      </span>
    );
  };
  return (
    <div className="flex max-h-96 flex-col rounded-md bg-panel xl:max-h-[calc(100dvh-22rem)] xl:min-h-60">
      <div aria-hidden className="grid grid-cols-2 gap-4 border-b border-line px-3 py-2 text-sm text-soft">
        <span>Original game</span>
        <span>Your continuation</span>
      </div>
      <ol aria-label="Moves of both games" tabIndex={0} className="figures min-h-0 overflow-y-auto [scrollbar-width:thin]">
        {Array.from({ length: steps }, (_, i) => i + 1).map((step) => (
          <li key={step} className={cn(step === parted && "border-t-2 border-inaccuracy")}>
            <button type="button" aria-current={step === at ? "step" : undefined} onClick={() => onSelect(step)} className={cn("grid h-11 w-full grid-cols-2 items-center gap-4 px-3 text-left hover:bg-raised lg:h-9", step === at && "bg-ink text-canvas hover:bg-ink")}>
              {cell("original", step)}
              {cell("mine", step)}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
