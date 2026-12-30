"use client";
import { Area, AreaChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { positionExpected, shortPosition, type PositionEval } from "@/domain/evaluation";
import { LABEL_TEXT } from "@/domain/explain";
import type { Game } from "@/domain/game";
import { isCritical, type Assessment } from "@/domain/scoring";

type Props = {
  game: Game;
  evals: (PositionEval | undefined)[];
  assessments: Assessment[];
  ply: number;
  onSelect: (ply: number) => void;
};
type Row = { ply: number; white: number | null; text: string; move: string };

const MARK: Partial<Record<string, string>> = { blunder: "#f07a72", mistake: "#ec8f55", brilliant: "#7fb2e5", great: "#7fb2e5" };

/** White's expected score by move. The same light and dark as the bar beside the board. Positions without a result are gaps. */
export default function EvalGraph({ game, evals, assessments, ply, onSelect }: Props) {
  const rows: Row[] = Array.from({ length: game.moves.length + 1 }, (_, i) => {
    const m = game.moves[i - 1];
    const white = positionExpected(evals[i], "w");
    return { ply: i, white: white === null ? null : Math.round(white * 1000) / 10, text: shortPosition(evals[i]), move: m ? `${m.moveNumber}${m.side === "w" ? "." : "..."} ${m.san}` : "Start" };
  });
  return (
    <figure>
      <figcaption className="mb-1 flex justify-between text-sm text-soft">
        <span>White’s expected score</span>
        <span className="figures text-ink">{rows[ply]?.text}</span>
      </figcaption>
      <div className="h-28 rounded-sm bg-[#0f1112]" role="img" aria-label="Expected score for White after each move. The move list holds the same values.">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} margin={{ top: 4, right: 0, bottom: 4, left: 0 }} accessibilityLayer={false} style={{ cursor: "pointer" }} onClick={(state) => state.activeLabel !== undefined && onSelect(Number(state.activeLabel))}>
            <XAxis dataKey="ply" type="number" domain={[0, Math.max(1, game.moves.length)]} hide />
            <YAxis domain={[0, 100]} hide />
            <ReferenceLine y={50} stroke="#6b757b" strokeDasharray="3 4" />
            <Area dataKey="white" type="linear" stroke="#f5f2ea" strokeWidth={1.5} fill="#ece7dc" fillOpacity={0.82} isAnimationActive={false} connectNulls={false} activeDot={{ r: 4, fill: "#4fb58c", stroke: "#0f1112" }} />
            <ReferenceLine x={ply} stroke="#4fb58c" strokeWidth={2} />
            {assessments.filter(isCritical).map((a) => {
              const y = rows[a.ply]?.white;
              const fill = MARK[a.label ?? ""];
              return y !== null && y !== undefined && fill ? <ReferenceDot key={a.ply} x={a.ply} y={y} r={4} fill={fill} stroke="#0f1112" strokeWidth={2} /> : null;
            })}
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: "#b0b7bb" }}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as Row | undefined;
                if (!active || !row) return null;
                const label = assessments[row.ply - 1]?.label;
                return (
                  <div className="figures rounded-sm border border-line bg-raised px-2 py-1 text-sm">
                    {row.move} <span className="text-soft">{row.text}</span>
                    {label && <div className="text-soft">{LABEL_TEXT[label].name}</div>}
                  </div>
                );
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
