import type { Assessment } from "./scoring";
import { detectHanging, detectMotifs, material, materialSwing } from "./tactics";
import { opposite, type GameMove } from "./game";
import { expectedOf, mateFor } from "./evaluation";

export const THEMES = ["mate", "fork", "pin", "discovered", "hanging", "defence", "conversion", "advantage"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_TEXT: Record<Theme, { name: string; detail: string }> = {
  mate: { name: "Forced mates", detail: "Missing a mate, or allowing one" },
  fork: { name: "Forks", detail: "One piece attacking two" },
  pin: { name: "Pins", detail: "A piece held in front of its king" },
  discovered: { name: "Discovered attacks", detail: "Moving one piece to open another" },
  hanging: { name: "Loose pieces", detail: "Leaving a piece that can simply be taken" },
  defence: { name: "Defence", detail: "Holding a worse position" },
  conversion: { name: "Converting", detail: "Keeping a winning position winning" },
  advantage: { name: "Finding the better plan", detail: "Errors without one of the patterns above" },
};

/** The main reason a move was an error, from conditions checked on the board. Order runs from most to least specific. */
export function themeOf(a: Assessment, move: GameMove, fenBefore: string): Theme {
  if (a.missedMate || a.allowedMate || (a.best && mateFor(a.best.score, a.side))) return "mate";
  if (detectHanging(fenBefore, move.uci, a.played?.pv[1])) return "hanging";
  const best = a.best?.pv ?? [];
  if (best[0]) {
    const wins = materialSwing(fenBefore, best.slice(0, 6), a.side) >= 2;
    const motif = wins && detectMotifs(fenBefore, best[0])[0]?.kind;
    if (motif === "fork" || motif === "pin" || motif === "discovered") return motif;
  }
  const before = a.best ? expectedOf(a.best.score, a.side) : 0.5;
  if (before <= 0.4) return "defence";
  if (before >= 0.75 && material(fenBefore, a.side) >= material(fenBefore, opposite(a.side))) return "conversion";
  return "advantage";
}
