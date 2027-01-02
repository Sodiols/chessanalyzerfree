"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { explainMove } from "@/domain/explain";
import { terminalOf, type Game } from "@/domain/game";
import { isCritical, isError, type Assessment } from "@/domain/scoring";
import { cn } from "@/lib/utils";
import { LabelName, withoutLabel } from "./labels";

type Filter = "critical" | "errors" | "missed" | "strong";
const TESTS: Record<Filter, (a: Assessment) => boolean> = {
  critical: isCritical,
  errors: isError,
  missed: (a) => a.missedOpportunity || a.missedMate,
  strong: (a) => a.label === "brilliant" || a.label === "great",
};

export function Moments({ game, assessments, fens, ply, onSelect, onContinue, onRetry }: { game: Game; assessments: Assessment[]; fens: string[]; ply: number; onSelect: (ply: number) => void; onContinue: (ply: number) => void; onRetry: (ply: number) => void }) {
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
                  {a.label && <LabelName label={a.label} className="ml-1 align-text-bottom" />}
                  <span className="block text-sm text-soft">{withoutLabel(explainMove(move, fens[a.ply - 1], a).headline, a.label)}</span>
                </button>
                {ply === a.ply && (
                  <div className="flex flex-wrap gap-1.5 bg-raised px-3 pb-2.5">
                    {(isError(a) || a.missedOpportunity) && (
                      <Button size="sm" onClick={() => onRetry(a.ply)}>
                        Try a different move
                      </Button>
                    )}
                    {!terminalOf(fens[a.ply]) && (
                      <Button size="sm" variant="quiet" onClick={() => onContinue(a.ply)}>
                        Continue from here
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
