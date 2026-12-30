"use client";
import { useState } from "react";
import { Select } from "@/components/ui/form";
import { explainMove, LABEL_TEXT } from "@/domain/explain";
import type { Game } from "@/domain/game";
import { isCritical, isError, type Assessment } from "@/domain/scoring";
import { cn } from "@/lib/utils";
import { LABEL_TONE } from "./labels";

type Filter = "critical" | "errors" | "missed" | "strong";
const TESTS: Record<Filter, (a: Assessment) => boolean> = {
  critical: isCritical,
  errors: isError,
  missed: (a) => a.missedOpportunity || a.missedMate,
  strong: (a) => a.label === "brilliant" || a.label === "great",
};

export function Moments({ game, assessments, fens, ply, onSelect }: { game: Game; assessments: Assessment[]; fens: string[]; ply: number; onSelect: (ply: number) => void }) {
  const [filter, setFilter] = useState<Filter>("critical");
  const [side, setSide] = useState<"both" | "w" | "b">("both");
  const shown = assessments.filter((a) => TESTS[filter](a) && (side === "both" || a.side === side));
  return (
    <div>
      <div className="grid grid-cols-2 gap-2 p-2">
        <Select label="Show" hideLabel value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="critical">Critical moments</option>
          <option value="errors">All errors</option>
          <option value="missed">Missed chances</option>
          <option value="strong">Great moves</option>
        </Select>
        <Select label="Player" hideLabel value={side} onChange={(e) => setSide(e.target.value as typeof side)}>
          <option value="both">Both players</option>
          <option value="w">{game.white.name}</option>
          <option value="b">{game.black.name}</option>
        </Select>
      </div>
      {shown.length === 0 ? (
        <p className="px-3 py-4 text-soft">No moves match this filter.</p>
      ) : (
        <ul className="divide-y divide-line/60">
          {shown.map((a) => {
            const move = game.moves[a.ply - 1];
            return (
              <li key={a.ply}>
                <button type="button" aria-current={ply === a.ply ? "step" : undefined} onClick={() => onSelect(a.ply)} className={cn("w-full px-3 py-2 text-left hover:bg-raised", ply === a.ply && "bg-raised")}>
                  <span className="figures font-medium">
                    {move.moveNumber}
                    {move.side === "w" ? "." : "..."} {move.san}
                  </span>{" "}
                  {a.label && (
                    <span className={cn("text-sm font-semibold", LABEL_TONE[a.label])}>
                      <span aria-hidden>{LABEL_TEXT[a.label].symbol}</span> {LABEL_TEXT[a.label].name}
                    </span>
                  )}
                  <span className="block text-sm text-soft">{explainMove(move, fens[a.ply - 1], a).headline}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
