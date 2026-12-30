import { positionExpected } from "@/domain/evaluation";
import { opposite, positionsOf, scoreFor, timeClass, type Game, type Side, type TimeClass } from "@/domain/game";
import { isError, summarize, type Phase } from "@/domain/scoring";
import { themeOf, type Theme } from "@/domain/themes";
import type { GameAnalysis } from "@/features/analysis/analyze-game";
import type { Opening } from "@/features/openings/book";

/** One of your games. Games without a known side, and study positions, never enter personal statistics. */
export type OwnGame = {
  game: Game;
  side: Side;
  score: number | null;
  speed: TimeClass;
  opening: Opening | null;
  analysis: GameAnalysis | null;
  accuracy: number | null;
  rating?: number;
  opponentRating?: number;
};

export function ownGames(games: Game[], analyses: GameAnalysis[], openingOf: (game: Game) => Opening | null): OwnGame[] {
  const byGame = new Map(analyses.map((a) => [a.gameId, a]));
  return games
    .filter((g) => g.playerSide && g.completion !== "study")
    .map((game) => {
      const side = game.playerSide!;
      const analysis = byGame.get(game.id) ?? null;
      const [me, them] = side === "w" ? [game.white, game.black] : [game.black, game.white];
      return { game, side, score: scoreFor(game.result, side), speed: timeClass(game.timeControl), opening: openingOf(game), analysis, accuracy: analysis ? summarize(analysis.assessments, side).accuracy : null, rating: me.rating, opponentRating: them.rating };
    })
    .sort((a, b) => (a.game.playedAt ?? "").localeCompare(b.game.playedAt ?? ""));
}

export type Filters = { source: string; side: string; speed: string; opening: string; from: string; to: string };
export const NO_FILTERS: Filters = { source: "", side: "", speed: "", opening: "", from: "", to: "" };
export const openingFamily = (o: Opening | null) => o?.name.split(":")[0] ?? "Unknown";

export function applyFilters(games: OwnGame[], f: Filters): OwnGame[] {
  return games.filter((g) => {
    const day = g.game.playedAt?.slice(0, 10);
    return (
      (!f.source || g.game.source === f.source) &&
      (!f.side || g.side === f.side) &&
      (!f.speed || g.speed === f.speed) &&
      (!f.opening || openingFamily(g.opening) === f.opening) &&
      (!f.from || (!!day && day >= f.from)) &&
      (!f.to || (!!day && day <= f.to))
    );
  });
}

export type Record3 = { wins: number; draws: number; losses: number; total: number };
export function record(games: Pick<OwnGame, "score">[]): Record3 {
  const r = { wins: 0, draws: 0, losses: 0, total: 0 };
  for (const { score } of games) {
    if (score === null) continue;
    r.total++;
    if (score === 1) r.wins++;
    else if (score === 0) r.losses++;
    else r.draws++;
  }
  return r;
}

export type PhaseStat = { phase: Phase; moves: number; errors: number; averageLoss: number };
export function phases(games: OwnGame[]): PhaseStat[] {
  return (["opening", "middlegame", "endgame"] as const).map((phase) => {
    const own = games.flatMap((g) => g.analysis?.assessments.filter((a) => a.side === g.side && a.phase === phase && a.loss !== null && a.label !== "book" && a.label !== "forced") ?? []);
    return { phase, moves: own.length, errors: own.filter((a) => a.label === "mistake" || a.label === "blunder").length, averageLoss: own.length ? own.reduce((s, a) => s + a.loss!, 0) / own.length : 0 };
  });
}

export type ThemeStat = { theme: Theme; count: number; games: number; cost: number; examples: { gameId: string; ply: number }[] };
export function recurringErrors(games: OwnGame[]): ThemeStat[] {
  const out = new Map<Theme, ThemeStat & { ids: Set<string> }>();
  for (const g of games) {
    if (!g.analysis) continue;
    const errors = g.analysis.assessments.filter((a) => a.side === g.side && isError(a) && (a.loss ?? 0) > 0.05);
    if (!errors.length) continue;
    const fens = positionsOf(g.game.startFen, g.game.moves);
    for (const a of errors) {
      const theme = themeOf(a, g.game.moves[a.ply - 1], fens[a.ply - 1]);
      const row = out.get(theme) ?? { theme, count: 0, games: 0, cost: 0, examples: [], ids: new Set<string>() };
      row.count++;
      row.cost += a.loss!;
      row.ids.add(g.game.id);
      row.examples.unshift({ gameId: g.game.id, ply: a.ply });
      out.set(theme, row);
    }
  }
  return [...out.values()].map(({ ids, ...r }) => ({ ...r, games: ids.size, examples: r.examples.slice(0, 3) })).sort((a, b) => b.cost - a.cost);
}

/** A side has to hold the advantage for three positions in a row, so a single unstable evaluation does not count. */
function reached(g: OwnGame, side: Side, level: number): boolean {
  let run = 0;
  for (const e of g.analysis?.evals ?? []) {
    const x = e?.terminal ? null : positionExpected(e, side);
    run = x !== null && x >= level ? run + 1 : 0;
    if (run >= 3) return true;
  }
  return false;
}

export type Chance = { chances: number; taken: number };
/** Winning positions you won, and losing positions you still saved. */
export function conversion(games: OwnGame[]): { winning: Chance; saved: Chance } {
  const done = games.filter((g) => g.analysis?.status === "complete" && g.score !== null);
  const winning = done.filter((g) => reached(g, g.side, 0.8));
  const losing = done.filter((g) => reached(g, opposite(g.side), 0.8));
  return {
    winning: { chances: winning.length, taken: winning.filter((g) => g.score === 1).length },
    saved: { chances: losing.length, taken: losing.filter((g) => g.score! > 0).length },
  };
}

export type ClockStat = { games: number; low: { moves: number; errors: number }; normal: { moves: number; errors: number } };
/** Error rate with less than a tenth of the starting time left (at least 10 seconds), against the rest. */
export function clockPressure(games: OwnGame[]): ClockStat {
  const out: ClockStat = { games: 0, low: { moves: 0, errors: 0 }, normal: { moves: 0, errors: 0 } };
  for (const g of games) {
    const base = Number(/^(\d+)(\+|$)/.exec(g.game.timeControl ?? "")?.[1]);
    if (!g.analysis || !base || g.game.moves.some((m) => m.clock === undefined)) continue;
    out.games++;
    const limit = Math.max(10, base / 10);
    for (const a of g.analysis.assessments) {
      if (a.side !== g.side || a.loss === null || a.label === "book" || a.label === "forced") continue;
      // The clock shown before this move is the one after the player's previous move.
      const before = g.game.moves[a.ply - 3]?.clock ?? base;
      const bucket = before < limit ? out.low : out.normal;
      bucket.moves++;
      if (a.label === "mistake" || a.label === "blunder") bucket.errors++;
    }
  }
  return out;
}
