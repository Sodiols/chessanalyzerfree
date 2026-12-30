"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading, PageHeader } from "@/components/ui/state";
import { LABEL_TEXT } from "@/domain/explain";
import { summarize } from "@/domain/scoring";
import { MoveMark } from "@/features/analysis/labels";
import { useTable } from "@/features/storage/provider";
import { formatDate } from "@/lib/utils";

const SHOWN = ["brilliant", "great", "mistake", "blunder"] as const;

export function Reports() {
  const games = useTable("games");
  const analyses = useTable("analyses");
  if (!games || !analyses) return <Loading />;
  const byGame = new Map(games.map((g) => [g.id, g]));
  const rows = analyses.filter((a) => byGame.has(a.gameId)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!rows.length) {
    return (
      <EmptyState title="No reports yet" action={<Button asChild variant="primary"><Link href="/analyzer">Analyze a game</Link></Button>}>
        A report is ready as soon as a game has been analyzed. You can print it, save it as PGN or JSON, or go back to its key positions.
      </EmptyState>
    );
  }
  return (
    <>
      <PageHeader title="Reports">Each analyzed game, ready to print or export.</PageHeader>
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((a) => {
          const g = byGame.get(a.gameId)!;
          const sides = (["w", "b"] as const).map((s) => summarize(a.assessments, s));
          const [w, b] = sides.map((s) => s.accuracy?.toFixed(1) ?? "–");
          const marks = SHOWN.map((label) => ({ label, n: sides.reduce((n, s) => n + (s.counts[label] ?? 0), 0) })).filter((m) => m.n > 0);
          return (
            <li key={a.gameId}>
              <Link href={`/reports/view?game=${encodeURIComponent(g.id)}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 px-2 py-3 hover:bg-panel sm:grid-cols-[minmax(0,1fr)_auto_4rem]">
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {g.white.name} – {g.black.name}
                  </span>
                  <span className="figures block text-sm text-soft">
                    {formatDate(g.playedAt)}, accuracy {w} and {b}
                    {a.status === "partial" && ", analysis stopped early"}
                  </span>
                </span>
                <span className="figures col-span-2 row-start-2 flex gap-4 text-sm sm:col-span-1 sm:col-start-2 sm:row-start-1">
                  {marks.map(({ label, n }) => (
                    <span key={label} className="inline-flex items-center gap-1.5">
                      <MoveMark label={label} className="size-4.5" /> {n}
                      <span className="sr-only">{LABEL_TEXT[label].name}</span>
                    </span>
                  ))}
                </span>
                <span className="figures text-right">{g.result === "*" ? "–" : g.result === "1/2-1/2" ? "½–½" : g.result}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
