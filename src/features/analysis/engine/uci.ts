import { toWhite, type EngineLine, type Score } from "@/domain/evaluation";
import type { Side } from "@/domain/game";

const UCI_MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** Parses one "info" line. Returns null for lines without a usable score and variation. */
export function parseInfo(line: string, sideToMove: Side): EngineLine | null {
  if (!line.startsWith("info ") || line.startsWith("info string")) return null;
  const words = line.trim().split(/\s+/);
  const after = (key: string) => {
    const i = words.indexOf(key);
    return i < 0 ? undefined : words[i + 1];
  };
  const at = words.indexOf("score");
  const depth = Number(after("depth"));
  const pvAt = words.indexOf("pv");
  if (at < 0 || pvAt < 0 || !Number.isInteger(depth)) return null;
  const type = words[at + 1];
  const value = Number(words[at + 2]);
  if ((type !== "cp" && type !== "mate") || !Number.isFinite(value) || (type === "mate" && value === 0)) return null;
  const pv: string[] = [];
  for (const word of words.slice(pvAt + 1)) {
    if (!UCI_MOVE.test(word)) break;
    pv.push(word);
  }
  if (!pv.length) return null;
  const bound = words.includes("lowerbound") ? "lower" : words.includes("upperbound") ? "upper" : undefined;
  // A bound is also from the side to move, so flipping the score flips the bound.
  const flipped = bound && sideToMove === "b" ? (bound === "lower" ? "upper" : "lower") : bound;
  return {
    rank: Number(after("multipv") ?? 1),
    depth,
    score: toWhite({ type, value } as Score, sideToMove),
    ...(flipped && { bound: flipped }),
    pv,
  };
}

export function parseBestMove(line: string): { bestMove: string | null } | null {
  const match = /^bestmove\s+(\S+)/.exec(line);
  if (!match) return null;
  return { bestMove: UCI_MOVE.test(match[1]) ? match[1] : null };
}

/** Collects the newest line per rank. An exact score is never replaced by a bound from the same or an earlier depth. */
export class LineCollector {
  private byRank = new Map<number, EngineLine>();

  add(line: EngineLine): boolean {
    const current = this.byRank.get(line.rank);
    if (current && line.depth < current.depth) return false;
    if (current && line.bound && !current.bound) return false;
    this.byRank.set(line.rank, line);
    return true;
  }

  lines(): EngineLine[] {
    return [...this.byRank.values()].sort((a, b) => a.rank - b.rank);
  }
}
