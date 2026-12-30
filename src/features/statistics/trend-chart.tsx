"use client";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type TrendPoint = { index: number; value: number; label: string; detail: string };

/** One measure, one axis. The table below each chart on the page carries the same numbers. */
export default function TrendChart({ points, name, digits = 0, domain }: { points: TrendPoint[]; name: string; digits?: number; domain?: [number, number] }) {
  return (
    <div className="h-52" role="img" aria-label={`${name}, oldest to newest. First ${points[0].value.toFixed(digits)}, latest ${points.at(-1)!.value.toFixed(digits)}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="#363d42" />
          <XAxis dataKey="index" type="number" domain={["dataMin", "dataMax"]} ticks={[points[0].index, points.at(-1)!.index]} tickFormatter={(i: number) => points.find((p) => p.index === i)?.label ?? ""} tick={{ fill: "#b0b7bb", fontSize: 12 }} axisLine={{ stroke: "#6b757b" }} tickLine={false} interval="preserveStartEnd" padding={{ left: 28, right: 28 }} />
          <YAxis width={44} domain={domain ?? ["dataMin - 20", "dataMax + 20"]} tick={{ fill: "#b0b7bb", fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => String(Math.round(v))} />
          <Line dataKey="value" type="linear" stroke="#4fb58c" strokeWidth={2} dot={points.length <= 40 ? { r: 4, fill: "#4fb58c", stroke: "#15181a", strokeWidth: 2 } : false} activeDot={{ r: 5 }} isAnimationActive={false} />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: "#b0b7bb" }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as TrendPoint | undefined;
              return active && p ? (
                <div className="figures rounded-sm border border-line bg-raised px-2 py-1 text-sm">
                  <span className="font-semibold">{p.value.toFixed(digits)}</span> <span className="text-soft">{p.label}</span>
                  <div className="text-soft">{p.detail}</div>
                </div>
              ) : null;
            }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
