import type { Attempt, Puzzle, Schedule } from "./types";

/**
 * Spaced repetition r1. A first-try solution moves the exercise one step along these intervals, in days. Solving it with help
 * repeats the current interval. Failing starts again at one day. Due dates are calendar days where the person is, so an
 * exercise becomes due at local midnight, whatever the clock or daylight saving does.
 */
export const INTERVALS = [1, 3, 7, 16, 35, 90, 180] as const;

/** YYYY-MM-DD in the local time zone, or a given one. */
export function localDay(at: Date, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Applies one attempt. The same attempt twice changes nothing. Practising before the due day never pushes the exercise
 * further away, but a failure always brings it back.
 */
export function nextSchedule(previous: Schedule | undefined, attempt: Attempt, today: string): Schedule {
  if (previous?.lastAttemptId === attempt.id) return previous;
  const base = { puzzleId: attempt.puzzleId, lastAttemptId: attempt.id, lastAt: attempt.at };
  if (attempt.outcome === "failed") return { ...base, stage: 0, due: addDays(today, 1) };
  if (previous && previous.due > today) return { ...previous, ...base };
  const stage = !previous ? 0 : attempt.outcome === "first-try" ? Math.min(previous.stage + 1, INTERVALS.length - 1) : previous.stage;
  return { ...base, stage, due: addDays(today, INTERVALS[stage]) };
}

export const isDue = (s: Schedule | undefined, today: string) => !s || s.due <= today;

/**
 * What to practise first: due reviews and new exercises, ranked by how often the theme appears in your errors, how much this one
 * cost, how recent the game is, and how sure the solution is. The score only orders the list and is never shown as a skill level.
 */
export function buildQueue(puzzles: Puzzle[], schedules: Schedule[], gameDates: Map<string, string>, today: string): Puzzle[] {
  const byId = new Map(schedules.map((s) => [s.puzzleId, s]));
  const frequency = new Map<string, number>();
  for (const p of puzzles) frequency.set(p.theme, (frequency.get(p.theme) ?? 0) + 1);
  const most = Math.max(1, ...frequency.values());
  const score = (p: Puzzle) => {
    const s = byId.get(p.id);
    const age = Math.max(0, (Date.parse(today) - Date.parse((gameDates.get(p.gameId) ?? p.createdAt).slice(0, 10))) / 86_400_000);
    return 0.35 * (frequency.get(p.theme)! / most) + 0.3 * Math.min(1, p.loss * 2) + 0.2 * Math.exp(-age / 60) + (p.confidence === "high" ? 0.1 : 0) + (s ? 0.25 : 0);
  };
  return puzzles.filter((p) => isDue(byId.get(p.id), today)).map((p) => [score(p), p] as const).sort((a, b) => b[0] - a[0] || a[1].id.localeCompare(b[1].id)).map(([, p]) => p);
}

export type Progress = { attempts: number; exercises: number; firstTry: number; hints: number };
/** First-try success counts the first attempt at each exercise only. */
export function progress(attempts: Attempt[]): Progress {
  const first = new Map<string, Attempt>();
  for (const a of [...attempts].sort((x, y) => x.at.localeCompare(y.at))) if (!first.has(a.puzzleId)) first.set(a.puzzleId, a);
  return { attempts: attempts.length, exercises: first.size, firstTry: [...first.values()].filter((a) => a.outcome === "first-try").length, hints: attempts.reduce((s, a) => s + a.hints, 0) };
}
