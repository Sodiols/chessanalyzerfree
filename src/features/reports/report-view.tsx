"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Board } from "@/components/board";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { expectedWhite, formatScore } from "@/domain/evaluation";
import { positionsOf, type Side } from "@/domain/game";
import { LabelName, MoveMark, withoutLabel } from "@/features/analysis/labels";
import { sounds } from "@/features/sound/manager";
import { landing, pieceSound, plan, praiseOnce } from "@/features/sound/plan";
import { cn, formatDate } from "@/lib/utils";
import { gameSummary, moveName, timeUse, type Snapshot } from "./snapshot";

/** One report for the local page, print and shared links. It renders only what the snapshot holds. */
export function ReportView({ snapshot: s, heading = "h1" }: { snapshot: Snapshot; heading?: "h1" | "h2" }) {
  const Title = heading;
  const fens = useMemo(() => positionsOf(s.startFen, s.moves), [s]);
  const [{ ply, cue }, setView] = useState({ ply: s.moments[0]?.ply ?? s.moves.length, cue: 0 });
  const board = useRef<HTMLDivElement>(null);
  const [first] = useState(() => praiseOnce());
  useEffect(() => {
    sounds.prepare("board", "marks");
    return sounds.cancel;
  }, []);
  /** Going back shows the badge at once. Any other choice lets it arrive. */
  const show = (to: number) => {
    if (to === ply - 1) sounds.play([{ sound: "putBack", at: landing() }]);
    else if (to !== ply) sounds.play(plan({ piece: pieceSound(fens[to - 1], s.moves[to - 1].uci), label: first(String(to)) ? s.moves[to - 1].label : undefined, landed: false, still: landing() === 0 }));
    setView((v) => ({ ply: to, cue: to > v.ply || to < v.ply - 1 ? v.cue + 1 : v.cue }));
    board.current?.scrollIntoView({ block: "nearest" });
  };
  const accuracy = (side: Side) => s.summary?.[side].accuracy?.toFixed(1) ?? "too few moves";
  const facts = [
    ["Result", s.ending ? `${s.result}, ${s.ending}` : s.result === "*" ? "Not recorded" : s.result],
    ["Played", s.playedAt && formatDate(s.playedAt)],
    ["Opening", s.opening],
    ["Time control", s.timeControl],
    ["Accuracy", s.summary && `${s.white} ${accuracy("w")}, ${s.black} ${accuracy("b")}`],
  ].filter((f): f is [string, string] => !!f[1]);
  const time = timeUse(s);
  return (
    <article className="print-sheet space-y-8">
      <header>
        <Logo className="mb-6 hidden h-8 w-auto print:block" title="" />
        <Title className="text-2xl sm:text-[1.75rem]">
          {s.white} – {s.black}
        </Title>
        <p className="mt-2 max-w-2xl">{gameSummary(s).join(" ")}</p>
        <dl className="figures mt-5 flex flex-wrap gap-x-10 gap-y-3 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-soft">{k}</dt>
              <dd className="font-medium break-words">{v}</dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="grid gap-8 items-start md:grid-cols-[minmax(0,26rem)_1fr] print:block">
        <div ref={board} className="print-board break-avoid scroll-my-4 md:sticky md:top-4">
          <Board fen={fens[ply]} orientation="w" lastMove={s.moves[ply - 1]?.uci} badge={{ label: s.moves[ply - 1]?.label, cue }} label="Report position" />
          <p className="mt-2 flex min-h-6 items-center gap-2" aria-live="polite">
            <span className="figures">{ply ? `After ${moveName(s, ply)}` : "Starting position"}</span>
            {s.moves[ply - 1]?.label && <LabelName label={s.moves[ply - 1].label!} />}
          </p>
          <div className="no-print mt-2 flex gap-2">
            <Button size="sm" disabled={ply === 0} onClick={() => show(ply - 1)}>
              Previous
            </Button>
            <Button size="sm" disabled={ply === s.moves.length} onClick={() => show(ply + 1)}>
              Next
            </Button>
          </div>
        </div>
        <section>
          <h2 className="text-xl">Critical moments</h2>
          {s.moments.length === 0 ? (
            <p className="mt-2 text-soft">{s.analysis ? "No critical moments were found." : "This game has not been analyzed yet."}</p>
          ) : (
            <ol className="mt-3 space-y-4">
              {s.moments.map((m) => {
                const label = s.moves[m.ply - 1].label;
                return (
                  <li key={m.ply} className="break-avoid">
                    <button type="button" onClick={() => show(m.ply)} className="figures font-semibold underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
                      {moveName(s, m.ply)}
                    </button>{" "}
                    {label && <LabelName label={label} className="ml-1 align-text-bottom" />}
                    <p className="mt-0.5">{withoutLabel(m.headline, label)}</p>
                    {m.points.length > 0 && <p className="text-soft">{m.points.join(" ")}</p>}
                    {m.better && <p className="figures mt-1 text-sm">Better: {m.better}</p>}
                    {m.reply && <p className="figures text-sm text-soft">Allowed: {m.reply}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {time && <TimeUse snapshot={s} use={time} />}

      <section>
        <h2 className="text-xl">Moves</h2>
        {s.intro && <p className="mt-2 text-soft">{s.intro}</p>}
        <p className="figures mt-3 max-w-4xl leading-8">
          {s.moves.map((m, i) => {
            const first = i === 0;
            const white = moveName(s, i + 1).includes(". ") && !moveName(s, i + 1).includes("...");
            return (
              <span key={i}>
                {(white || first) && <span className="text-soft">{moveName(s, i + 1).split(" ")[0]} </span>}
                <span className="whitespace-nowrap">
                <button type="button" onClick={() => show(i + 1)} className={cn("rounded-sm px-0.5 hover:bg-raised", ply === i + 1 && "bg-ink text-canvas hover:bg-ink")}>
                  {m.san}
                </button>
                {m.label && ["inaccuracy", "mistake", "blunder", "great", "brilliant"].includes(m.label) && <MoveMark label={m.label} className="ml-0.5 inline-block align-[-0.15em]" />}
                </span>
                {m.comment && <span className="text-soft"> ({m.comment})</span>}{" "}
              </span>
            );
          })}
          <span className="font-semibold">{s.result === "*" ? "" : s.result}</span>
        </p>
      </section>

      {s.analysis && (
        <details className="break-avoid">
          <summary className="font-medium">Evaluation table</summary>
          <table className="figures mt-3 w-full max-w-xl text-left text-sm">
            <thead className="text-soft">
              <tr>
                <th scope="col" className="py-1 font-normal">Move</th>
                <th scope="col" className="py-1 font-normal">Evaluation</th>
                <th scope="col" className="py-1 font-normal">White’s expected score</th>
                <th scope="col" className="py-1 font-normal">Given up</th>
              </tr>
            </thead>
            <tbody>
              {s.moves.map((m, i) => (
                <tr key={i} className="border-t border-line/60">
                  <th scope="row" className="py-0.5 font-normal">{moveName(s, i + 1)}</th>
                  <td>{m.score ? formatScore(m.score) : "–"}</td>
                  <td>{m.score ? `${Math.round(expectedWhite(m.score) * 100)}%` : "–"}</td>
                  <td>{m.loss === undefined ? "–" : m.loss.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {s.analysis && (
        <p className="text-sm text-soft">
          {s.analysis.engine}{s.analysis.profile === "quick" ? ", quick settings" : ""}{s.analysis.status === "partial" ? ", stopped early" : ""}. Labels and accuracy use this app’s own method ({s.analysis.evalVersion}) and are not comparable with other sites.
        </p>
      )}
    </article>
  );
}

const seconds = (n: number) => (n >= 60 ? `${Math.floor(n / 60)}m ${Math.round(n % 60)}s` : `${n < 10 ? n.toFixed(1) : Math.round(n)}s`);

/** White above the line, Black below, on one shared scale. */
function TimeUse({ snapshot: s, use }: { snapshot: Snapshot; use: NonNullable<ReturnType<typeof timeUse>> }) {
  const max = Math.max(1, ...use.map((u) => u.seconds));
  const longest = [...use].sort((a, b) => b.seconds - a.seconds).slice(0, 3);
  const average = (side: Side) => {
    const own = use.filter((u) => u.side === side);
    return own.reduce((t, u) => t + u.seconds, 0) / (own.length || 1);
  };
  const width = 100 / Math.ceil(use.length / 2);
  return (
    <section className="break-avoid">
      <h2 className="text-xl">Time used</h2>
      <p className="mt-1 text-soft">
        Average per move: {s.white} {seconds(average("w"))}, {s.black} {seconds(average("b"))}. Longest: {longest.map((u) => `${moveName(s, u.ply)} (${seconds(u.seconds)})`).join(", ")}.
      </p>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-3 h-32 w-full" role="img" aria-label={`Time per move. ${s.white} above the line, ${s.black} below. Longest think ${seconds(max)}.`}>
        {use.map((u) => {
          const h = (u.seconds / max) * 19;
          return (
            <rect key={u.ply} x={Math.floor((u.ply - 3) / 2) * width + width * 0.12} width={width * 0.76} y={u.side === "w" ? 20 - h : 20} height={h} fill={u.side === "w" ? "#ece7dc" : "#6f7f8c"}>
              <title>{`${moveName(s, u.ply)}: ${seconds(u.seconds)}`}</title>
            </rect>
          );
        })}
        <line x1="0" x2="100" y1="20" y2="20" stroke="#6b757b" strokeWidth="0.3" />
      </svg>
      <p className="flex justify-between text-sm text-soft">
        <span>{s.white} above, {s.black} below</span>
        <span>Tallest bar: {seconds(max)}</span>
      </p>
    </section>
  );
}
