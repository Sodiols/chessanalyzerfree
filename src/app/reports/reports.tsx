"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading, PageHeader } from "@/components/ui/state";
import { summarize } from "@/domain/scoring";
import { useTable } from "@/features/storage/provider";
import { formatDate } from "@/lib/utils";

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
          const [w, b] = (["w", "b"] as const).map((s) => summarize(a.assessments, s).accuracy?.toFixed(1) ?? "–");
          return (
            <li key={a.gameId}>
              <Link href={`/reports/view?game=${encodeURIComponent(g.id)}`} className="grid grid-cols-[1fr_auto] gap-x-4 px-1 py-3 hover:bg-panel">
                <span className="truncate font-medium">
                  {g.white.name} – {g.black.name}
                </span>
                <span className="figures">{g.result === "*" ? "–" : g.result}</span>
                <span className="figures text-sm text-soft">
                  {formatDate(g.playedAt)}, accuracy {w} and {b}
                  {a.status === "partial" && ", analysis stopped early"}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
