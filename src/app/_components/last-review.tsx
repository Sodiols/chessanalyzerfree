"use client";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { Side } from "@/domain/game";
import { summarize } from "@/domain/scoring";
import { MoveMark } from "@/features/analysis/labels";
import { useTable } from "@/features/storage/provider";
import { formatDate } from "@/lib/utils";

/** The way back into the game that was analyzed last on this device. Nothing to show on a first visit. */
export function LastReview() {
  const games = useTable("games");
  const analyses = useTable("analyses");
  const analysis = analyses?.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)).find((a) => games?.some((g) => g.id === a.gameId));
  const game = analysis && games?.find((g) => g.id === analysis.gameId);
  if (!game) return null;
  const sides: Side[] = game.playerSide ? [game.playerSide] : ["w", "b"];
  const count = (label: "brilliant" | "great" | "mistake" | "blunder") => sides.reduce((n, s) => n + (summarize(analysis.assessments, s).counts[label] ?? 0), 0);
  const found = (["brilliant", "great", "mistake", "blunder"] as const).map((label) => ({ label, n: count(label) })).filter((f) => f.n > 0);
  return (
    <section aria-labelledby="last-review" className="mt-8 border-t border-line pt-5">
      <h2 id="last-review" className="text-base">Your last review</h2>
      <Link href={`/analyzer?game=${encodeURIComponent(game.id)}`} className="group mt-2 flex items-center gap-4 rounded-md bg-panel px-4 py-3 hover:bg-raised">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            {game.white.name} – {game.black.name}
          </span>
          <span className="figures flex flex-wrap items-center gap-x-3 text-sm text-soft">
            {formatDate(game.playedAt)}
            {found.map(({ label, n }) => (
              <span key={label} className="inline-flex items-center gap-1">
                <MoveMark label={label} /> {n} {n === 1 ? label : { brilliant: "brilliant", great: "great", mistake: "mistakes", blunder: "blunders" }[label]}
              </span>
            ))}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 font-medium">
          Continue <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
        </span>
      </Link>
    </section>
  );
}
