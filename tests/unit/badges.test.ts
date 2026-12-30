import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { flight, FLIGHT_MS, origin, travelled } from "@/components/flight";
import { LABEL_LOOK, labelAt } from "@/features/analysis/labels";
import { LABELS } from "@/domain/scoring";
import { labelled } from "../fixtures/labels";

const BOARD = 640;
const SQUARE = BOARD / 8;
const SIZE = 27.2;
const read = (frame: Keyframe) => {
  const [x, y, degrees, scale] = [...String(frame.transform).matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  return { t: frame.offset!, x, y, degrees, scale };
};
const squares = Array.from({ length: 64 }, (_, i) => ({ column: i % 8, row: Math.floor(i / 8) }));
const fly = (column: number, row: number) => {
  const from = origin(column, row);
  const anchor = { x: Math.min((column + 0.82) * SQUARE, BOARD - SIZE / 2), y: Math.max((row + 0.18) * SQUARE, SIZE / 2) };
  return { anchor, from: { x: from.x * SQUARE, y: from.y * SQUARE }, frames: flight({ x: from.x * SQUARE, y: from.y * SQUARE }, anchor, SIZE, BOARD).map(read) };
};

describe("the Brilliant flight", () => {
  it("gathers for a fifth, accelerates, and arrives at 80 percent", () => {
    expect(FLIGHT_MS).toBe(440);
    expect(travelled(0)).toBe(0);
    expect(travelled(0.2)).toBeCloseTo(0.08);
    expect(travelled(0.8)).toBe(1);
    const speeds = Array.from({ length: 15 }, (_, i) => travelled((i + 1) * 0.05) - travelled(i * 0.05));
    expect(speeds.every((v, i) => i === 0 || v > speeds[i - 1])).toBe(true);
  });

  it("comes from far away and never leaves the board, for every square", () => {
    for (const { column, row } of squares) {
      const { anchor, from, frames } = fly(column, row);
      expect(Math.hypot(from.x - anchor.x, from.y - anchor.y), `${column},${row}`).toBeGreaterThanOrEqual(3.9 * SQUARE);
      for (const f of frames) {
        const r = (SIZE * f.scale) / 2;
        for (const [value, rest] of [[f.x, anchor.x], [f.y, anchor.y]]) {
          expect(rest + value - r, `${column},${row} at ${f.t}`).toBeGreaterThan(-0.05);
          expect(rest + value + r, `${column},${row} at ${f.t}`).toBeLessThan(BOARD + 0.05);
        }
      }
    }
    expect(origin(2, 4)).toEqual({ x: 7.4, y: 0.6 });
    expect(origin(6, 4).x).toBe(0.6 + 0);
  });

  it("passes the anchor once by at most 3 pixels and ends exactly on it", () => {
    for (const { column, row } of squares) {
      const { frames } = fly(column, row);
      expect(frames[0].scale).toBe(0.52);
      expect(Math.abs(frames[0].degrees)).toBe(13);
      expect(frames.at(-1)).toMatchObject({ t: 1, x: 0, y: 0, degrees: 0, scale: 1 });
      const landed = frames.filter((f) => f.t > 0.8);
      const past = landed.map((f) => Math.hypot(f.x, f.y));
      expect(Math.max(...past)).toBeLessThanOrEqual(3);
      expect(Math.max(...landed.map((f) => f.scale))).toBeCloseTo(1.06, 1);
      const peak = landed.findIndex((f) => f.scale === Math.max(...landed.map((l) => l.scale)));
      expect(landed.slice(peak).every((f, i, all) => i === 0 || f.scale <= all[i - 1].scale)).toBe(true);
    }
  });
});

describe("badges", () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  it("cover all ten labels with readable symbols", () => {
    expect(Object.keys(LABEL_LOOK).sort()).toEqual([...LABELS].sort());
    for (const label of LABELS) expect((luminance("#fdf9ee") + 0.05) / (luminance(LABEL_LOOK[label].fill) + 0.05), label).toBeGreaterThanOrEqual(3);
  });

  it("belong to the active game and the move just played", () => {
    const { game, analysis } = labelled("labels");
    expect(LABELS.every((l) => analysis.assessments.some((a) => a.label === l))).toBe(true);
    expect(labelAt(game, analysis, 7)).toBe("brilliant");
    expect(labelAt(game, analysis, 0)).toBeUndefined();
    expect(labelAt(game, null, 7)).toBeUndefined();
    expect(labelAt({ ...game, id: "another" }, analysis, 7)).toBeUndefined();
    const shifted = { ...analysis, assessments: analysis.assessments.slice(1) };
    expect(labelAt(game, shifted, 7)).toBeUndefined();
    const unknown = { ...analysis, assessments: analysis.assessments.map((a) => ({ ...a, label: null })) };
    expect(labelAt(game, unknown, 7)).toBeUndefined();
  });

  it("keep fixtures out of the product", () => {
    const files = readdirSync("src", { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.tsx?$/.test(f.name));
    for (const f of files) expect(readFileSync(join(f.parentPath, f.name), "utf8"), f.name).not.toMatch(/tests\/|fixtures/);
  });
});
