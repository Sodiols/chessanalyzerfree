"use client";
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { positionExpected, shortPosition } from "@/domain/evaluation";
import type { Game } from "@/domain/game";
import { evalAt, type GameAnalysis } from "@/features/analysis/analyze-game";

type Row = { game: Game; analysis?: GameAnalysis };
type Props = { rows: { original: Row; mine: Row }; branch: number; steps: number; parted: number | null; at: number; onSelect: (step: number) => void };

/** White's expected score in both games over the same steps. One dashed and one solid line, so color is not needed to tell them apart. */
export default function ComparisonGraph({ rows, branch, steps, parted, at, onSelect }: Props) {
  const at0 = (row: Row, step: number) => (branch + step > row.game.moves.length ? undefined : evalAt(row.analysis ?? null, branch + step));
  const data = Array.from({ length: steps + 1 }, (_, step) => {
    const [a, b] = [at0(rows.original, step), at0(rows.mine, step)];
    const share = (v: typeof a) => {
      const white = positionExpected(v, "w");
      return white === null ? null : Math.round(white * 1000) / 10;
    };
    return { step, original: share(a), mine: share(b), a: shortPosition(a), b: shortPosition(b) };
  });
  return (
    <figure>
      <figcaption className="mb-1 flex flex-wrap items-center justify-between gap-x-4 text-sm text-soft">
        <span>White’s expected score in both games</span>
        <span className="flex gap-4">
          <Key dashed>Original</Key>
          <Key>Yours</Key>
        </span>
      </figcaption>
      <div className="h-36 rounded-sm bg-[#0f1112]" role="img" aria-label="Expected score for White in both games after each step. The list of moves holds the same values.">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: 8 }} accessibilityLayer={false} style={{ cursor: "pointer" }} onClick={(state) => state.activeLabel !== undefined && onSelect(Number(state.activeLabel))}>
            <XAxis dataKey="step" type="number" domain={[0, Math.max(1, steps)]} hide />
            <YAxis domain={[0, 100]} hide />
            <ReferenceLine y={50} stroke="#6b757b" strokeDasharray="1 4" />
            {parted !== null && <ReferenceLine x={parted} stroke="#dcb44e" />}
            <ReferenceLine x={at} stroke="#edeae2" strokeOpacity={0.6} />
            <Line dataKey="original" type="linear" stroke="#b0b7bb" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            <Line dataKey="mine" type="linear" stroke="#4fb58c" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: "#b0b7bb" }}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
                return active && row ? (
                  <div className="figures rounded-sm border border-line bg-raised px-2 py-1 text-sm">
                    Original {row.a}, yours {row.b}
                  </div>
                ) : null;
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

const Key = ({ dashed, children }: { dashed?: boolean; children: string }) => (
  <span className="flex items-center gap-1.5">
    <svg aria-hidden viewBox="0 0 24 4" className="h-1 w-6">
      <line x1="0" y1="2" x2="24" y2="2" stroke={dashed ? "#b0b7bb" : "#4fb58c"} strokeWidth="2.5" strokeDasharray={dashed ? "5 4" : undefined} />
    </svg>
    {children}
  </span>
);
