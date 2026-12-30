"use client";
import { useMemo, useState } from "react";
import { Board } from "@/components/board";
import { Button } from "@/components/ui/button";
import { expectedWhite, formatScore } from "@/domain/evaluation";
import { LABEL_TEXT } from "@/domain/explain";
import { positionsOf, type Side } from "@/domain/game";
import { LABEL_TONE } from "@/features/analysis/labels";
import { cn, formatDate } from "@/lib/utils";
import { gameSummary, moveName, timeUse, type Snapshot } from "./snapshot";

/** One report for the local page, print and shared links. It renders only what the snapshot holds. */
export function ReportView({ snapshot: s, heading = "h1" }: { snapshot: Snapshot; heading?: "h1" | "h2" }) {
  const Title = heading;
  const fens = useMemo(() => positionsOf(s.startFen, s.moves), [s]);
  const [ply, setPly] = useState(s.moments[0]?.ply ?? s.moves.length);
  const facts = [
    ["Result", s.ending ? `${s.result}, ${s.ending}` : s.result === "*" ? "Not recorded" : s.result],
    ["Played", s.playedAt && formatDate(s.playedAt)],
    ["Opening", s.opening],
    ["Time control", s.timeControl],
  ].filter((f): f is [string, string] => !!f[1]);
  const time = timeUse(s);
  const accuracy = (side: Side) => s.summary?.[side].accuracy?.toFixed(1) ?? "Too few moves";
  return (
    <article className="print-sheet space-y-8">
      <header>
        <Title className="text-2xl sm:text-3xl">
          {s.white} – {s.black}
        </Title>
        <p className="mt-2 max-w-2xl">{gameSummary(s).join(" ")}</p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-soft">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
          {s.summary && (
            <div className="contents">
              <dt className="text-soft">Accuracy</dt>
              <dd className="figures">
                {s.white} {accuracy("w")}, {s.black} {accuracy("b")}
              </dd>
            </div>
          )}
        </dl>
      </header>

      <div className="grid gap-8 md:grid-cols-[minmax(0,22rem)_1fr] print:block">
        <div className="print-board break-avoid">
          <Board fen={fens[ply]} orientation="w" lastMove={s.moves[ply - 1]?.uci} label="Report position" />
          <p className="figures mt-2 text-sm text-soft">{ply ? `After ${moveName(s, ply)}` : "Starting position"}</p>
          <div className="no-print mt-2 flex gap-2">
            <Button size="sm" onClick={() => setPly((p) => Math.max(0, p - 1))}>
              Previous
            </Button>
            <Button size="sm" onClick={() => setPly((p) => Math.min(s.moves.length, p + 1))}>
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
                  <li key={m.ply} className="break-avoid border-l-2 border-line-strong pl-3">
                    <button type="button" onClick={() => setPly(m.ply)} className="figures font-semibold underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
                      {moveName(s, m.ply)}
                    </button>{" "}
                    {label && (
                      <span className={cn("text-sm font-semibold", LABEL_TONE[label])}>
                        <span aria-hidden>{LABEL_TEXT[label].symbol}</span> {LABEL_TEXT[label].name}
                      </span>
                    )}
                    <p className="mt-0.5">{m.headline}</p>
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
                <button type="button" onClick={() => setPly(i + 1)} className={cn("rounded-sm px-0.5 hover:bg-raised", ply === i + 1 && "bg-emerald-deep text-white")}>
                  {m.san}
                </button>
                {m.label && ["inaccuracy", "mistake", "blunder", "great", "brilliant"].includes(m.label) && <span className={cn("font-bold", LABEL_TONE[m.label])}>{LABEL_TEXT[m.label].symbol}</span>}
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
          {s.analysis.engine}, {s.analysis.profile} settings{s.analysis.status === "partial" ? ", stopped early" : ""}. Labels and accuracy use this app’s own method ({s.analysis.evalVersion}) and are not comparable with other sites.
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
