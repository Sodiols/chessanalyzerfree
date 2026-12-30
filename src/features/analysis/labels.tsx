import type { ReactNode } from "react";
import { LABEL_TEXT } from "@/domain/explain";
import type { Game } from "@/domain/game";
import type { Label } from "@/domain/scoring";
import { cn } from "@/lib/utils";
import type { GameAnalysis } from "./analyze-game";

/** How a badge arrives on the board. `parts` animate the elements marked data-part, in order. Brilliant flies instead: see flight.ts. */
export type Arrival = { ms: number; /** When it touches down, for the sound. */ touch: number; easing?: string; root: Keyframe[]; parts?: Keyframe[][] };
type Look = {
  /** Text color on the dark panels. */
  tone: string;
  /** Badge color. All carry an ivory symbol at 3:1 or better. */
  fill: string;
  symbol: ReactNode;
  arrival: Arrival | "flight";
};

const OUT = "cubic-bezier(0.2, 0.8, 0.3, 1)";
const fade: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const appear: Keyframe[] = [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1 }];
const page: Keyframe[] = [{ transform: "scaleX(0.06)" }, { transform: "scaleX(1)" }];
const stroke = (start: number, end: number): Keyframe[] => [{ strokeDashoffset: 1 }, { strokeDashoffset: 1, offset: start }, { strokeDashoffset: 0, offset: end }, { strokeDashoffset: 0 }];

const line = { fill: "none", stroke: "currentColor", strokeWidth: 3.2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const bang = (x: number) => (
  <>
    <path d={`M${x - 2.3} 7.4Q${x} 6.2 ${x + 2.3} 7.4L${x + 1.35} 18.3Q${x} 19.1 ${x - 1.35} 18.3Z`} />
    <circle cx={x} cy={23.3} r={2.15} />
  </>
);
const query = (x: number, width = 3) => (
  <>
    <path {...line} strokeWidth={width} d={`M${x - 3.6} 11.6A3.75 3.75 0 1 1 ${x + 1.9} 14.8C${x + 0.5} 15.7 ${x} 16.5 ${x} 18`} />
    <circle cx={x} cy={23.3} r={2.05} />
  </>
);

/** The one place that says how a move quality looks and moves. Names and plain-text symbols stay in LABEL_TEXT. */
export const LABEL_LOOK: Record<Label, Look> = {
  brilliant: {
    tone: "text-brilliant",
    fill: "#00a093",
    // Leans forward, so it never reads as two copies of Great.
    symbol: (
      <g transform="translate(2.75 0) skewX(-9)">
        {bang(11.4)}
        {bang(20.2)}
      </g>
    ),
    arrival: "flight",
  },
  great: {
    tone: "text-great",
    fill: "#3a7bc8",
    symbol: bang(16),
    arrival: { ms: 210, touch: 126, easing: "ease-out", root: [{ opacity: 0, transform: "translateY(34%)" }, { opacity: 1, transform: "translateY(-14%)", offset: 0.6 }, { opacity: 1, transform: "none" }] },
  },
  book: {
    tone: "text-book",
    fill: "#4a6d8f",
    symbol: (
      <>
        <path data-part="" style={{ transformOrigin: "16px 16px" }} d="M15.2 11.2C13.2 9.6 10 9.1 6.6 9.7V21.7C10 21.1 13.2 21.6 15.2 23.2Z" />
        <path data-part="" style={{ transformOrigin: "16px 16px" }} d="M16.8 11.2C18.8 9.6 22 9.1 25.4 9.7V21.7C22 21.1 18.8 21.6 16.8 23.2Z" />
      </>
    ),
    arrival: { ms: 170, touch: 0, easing: OUT, root: appear, parts: [page, page] },
  },
  best: {
    tone: "text-emerald",
    fill: "#2a9669",
    symbol: <path d="M16 5.6C17 12.2 19.8 15 26.4 16C19.8 17 17 19.8 16 26.4C15 19.8 12.2 17 5.6 16C12.2 15 15 12.2 16 5.6Z" />,
    arrival: { ms: 180, touch: 60, easing: OUT, root: [{ opacity: 0, transform: "scale(0.4)" }, { opacity: 1, offset: 0.35 }, { opacity: 1, transform: "none" }] },
  },
  excellent: {
    tone: "text-emerald",
    fill: "#2f8560",
    symbol: (
      <>
        <path data-part="" {...line} strokeWidth={2.9} pathLength={1} strokeDasharray="1 1" d="M6.2 16.9L10.4 21.2L18.4 11.4" />
        <path data-part="" {...line} strokeWidth={2.9} pathLength={1} strokeDasharray="1 1" d="M15.9 20.2L16.9 21.2L25 11.4" />
      </>
    ),
    arrival: { ms: 160, touch: 16, root: appear, parts: [stroke(0.1, 0.55), stroke(0.5, 1)] },
  },
  good: { tone: "text-soft", fill: "#5b7a6a", symbol: <path {...line} d="M9.6 16.8L14.2 21.4L22.8 11.2" />, arrival: { ms: 110, touch: 50, root: fade } },
  forced: {
    tone: "text-soft",
    fill: "#647079",
    symbol: <path {...line} d="M8.2 16H22.6M16.9 9.9L23 16L16.9 22.1" />,
    arrival: { ms: 110, touch: 50, easing: OUT, root: [{ opacity: 0, transform: "translateX(-38%)" }, { opacity: 1, transform: "none" }] },
  },
  inaccuracy: {
    tone: "text-inaccuracy",
    fill: "#b07d12",
    symbol: (
      <>
        {query(11.4, 2.8)}
        {bang(21.4)}
      </>
    ),
    arrival: { ms: 140, touch: 40, easing: "ease-out", root: [{ opacity: 0, transform: "scale(0.9)" }, { opacity: 1, transform: "none" }] },
  },
  mistake: {
    tone: "text-mistake",
    fill: "#cf651f",
    symbol: query(16, 3.2),
    arrival: { ms: 150, touch: 80, easing: OUT, root: [{ opacity: 0, transform: "translateY(-32%)" }, { opacity: 1, transform: "none" }] },
  },
  blunder: {
    tone: "text-blunder",
    fill: "#df4f4a",
    symbol: (
      <>
        {query(10.9, 2.8)}
        {query(21.1, 2.8)}
      </>
    ),
    // Comes down fast, presses in once, and stays.
    arrival: { ms: 170, touch: 105, root: [{ opacity: 0, transform: "translateY(-28%) scale(1.3)", easing: "ease-in" }, { opacity: 1, transform: "scale(0.93)", offset: 0.62, easing: "ease-out" }, { opacity: 1, transform: "none" }] },
  },
};

/** The badge itself, always decorative: the name belongs in text next to it. The dark edge keeps it apart from any square or piece. */
export function MoveMark({ label, className }: { label: Label; className?: string }) {
  const { fill, symbol } = LABEL_LOOK[label];
  return (
    <svg viewBox="0 0 32 32" aria-hidden data-mark={label} className={cn("size-4 shrink-0", className)}>
      <circle cx={16} cy={16} r={15.2} fill={fill} stroke="#0f1214" strokeWidth={1.6} />
      <g fill="currentColor" color="#fdf9ee">
        {symbol}
      </g>
    </svg>
  );
}

/** Badge and name together, for running text and lists. */
export function LabelName({ label, className }: { label: Label; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", LABEL_LOOK[label].tone, className)}>
      <MoveMark label={label} /> {LABEL_TEXT[label].name}
    </span>
  );
}

/** "Mistake: Qxa6 was better" without the first word, for places where the label already stands next to it. */
export const withoutLabel = (headline: string, label?: Label | null) => (label ? headline.replace(`${LABEL_TEXT[label].name}: `, "") : headline);

/** The quality of the recorded move that led to `ply`. Nothing for the start, unknown labels, or an analysis of something else. */
export function labelAt(game: Game, analysis: GameAnalysis | null, ply: number): Label | undefined {
  const move = game.moves[ply - 1];
  const a = analysis?.gameId === game.id ? analysis.assessments[ply - 1] : undefined;
  return move && a && a.ply === ply && a.side === move.side ? (a.label ?? undefined) : undefined;
}
