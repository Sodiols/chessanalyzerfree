import type { TimeClass } from "@/domain/game";
import type { OwnGame } from "./stats";

/**
 * Experimental strength estimate s1.
 *
 * Input: results against opponents with imported ratings, inside one pool (one site and one time control). Pools are never
 * mixed because their scales differ. Method: maximum likelihood on the Elo curve, with two virtual draws against an average
 * opponent so that short streaks do not run off to infinity. Accuracy is deliberately not an input: a strong opponent and hard
 * positions lower it, and no held-out test here has shown that it adds information.
 *
 * Validation: the newest 30% of games are predicted from the older 70%. A number is shown only when the predictions beat both a
 * coin flip and the player's own results average, on at least 10 held-out games.
 */
export const MIN_GAMES = 30;
export const MIN_HELD_OUT = 10;

export type RatedGame = { opponent: number; score: number };
const expected = (rating: number, opponent: number) => 1 / (1 + 10 ** ((opponent - rating) / 400));
const SLOPE = Math.LN10 / 400;

export function fit(games: RatedGame[]): { rating: number; error: number } {
  const average = games.reduce((s, g) => s + g.opponent, 0) / games.length;
  const data = [...games, { opponent: average, score: 0.5 }, { opponent: average, score: 0.5 }];
  let [low, high] = [average - 1200, average + 1200];
  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2;
    if (data.reduce((s, g) => s + g.score - expected(middle, g.opponent), 0) > 0) low = middle;
    else high = middle;
  }
  const rating = (low + high) / 2;
  const information = data.reduce((s, g) => s + expected(rating, g.opponent) * (1 - expected(rating, g.opponent)), 0) * SLOPE ** 2;
  return { rating, error: 1 / Math.sqrt(information) };
}

const logLoss = (score: number, p: number) => -(score * Math.log(p) + (1 - score) * Math.log(1 - p));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export type Strength =
  | { status: "too-few"; games: number }
  | { status: "not-validated"; games: number }
  | { status: "estimated"; games: number; rating: number; low: number; high: number; heldOut: number };

/** `games` must be in playing order. */
export function estimateStrength(games: RatedGame[]): Strength {
  const n = games.length;
  const split = Math.floor(n * 0.7);
  if (n < MIN_GAMES || n - split < MIN_HELD_OUT) return { status: "too-few", games: n };
  const [past, future] = [games.slice(0, split), games.slice(split)];
  const { rating } = fit(past);
  const base = Math.min(0.98, Math.max(0.02, mean(past.map((g) => g.score))));
  const model = mean(future.map((g) => logLoss(g.score, expected(rating, g.opponent))));
  const average = mean(future.map((g) => logLoss(g.score, base)));
  if (model >= Math.LN2 || model >= average) return { status: "not-validated", games: n };
  const all = fit(games);
  const round = (x: number) => Math.round(x / 10) * 10;
  return { status: "estimated", games: n, rating: round(all.rating), low: round(all.rating - 1.96 * all.error), high: round(all.rating + 1.96 * all.error), heldOut: future.length };
}

export type Pool = { source: string; speed: TimeClass; games: number; latestRating?: number; performance: number | null; strength: Strength };

/** Performance needs 5 rated opponents and describes those games only. */
export function pools(games: OwnGame[]): Pool[] {
  const groups = new Map<string, OwnGame[]>();
  for (const g of games) {
    if (g.game.source === "pgn" || g.speed === "unknown" || g.score === null) continue;
    const key = `${g.game.source}|${g.speed}`;
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  return [...groups.values()]
    .map((list) => {
      const rated = list.filter((g) => g.opponentRating && g.game.rated !== false).map((g) => ({ opponent: g.opponentRating!, score: g.score! }));
      return { source: list[0].game.source, speed: list[0].speed, games: list.length, latestRating: list.findLast((g) => g.rating)?.rating, performance: rated.length >= 5 ? Math.round(fit(rated.slice(-20)).rating) : null, strength: estimateStrength(rated) };
    })
    .sort((a, b) => b.games - a.games);
}
