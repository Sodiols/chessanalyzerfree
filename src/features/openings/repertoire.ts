import { positionKey, positionsOf, type Side } from "@/domain/game";
import type { OwnGame } from "@/features/statistics/stats";

export type RepertoireMove = { uci: string; san: string; fen: string; count: number; points: number; scored: number; errors: number; examples: { gameId: string; ply: number }[] };
export type Repertoire = Map<string, { mine: boolean; moves: RepertoireMove[] }>;

export const REPERTOIRE_PLIES = 24;

/** Keyed by position rather than move order, so transpositions add up in one place. */
export function buildRepertoire(games: OwnGame[], side: Side): Repertoire {
  const book: Repertoire = new Map();
  for (const g of games) {
    if (g.side !== side) continue;
    const fens = positionsOf(g.game.startFen, g.game.moves.slice(0, REPERTOIRE_PLIES));
    const seen = new Set<string>();
    for (const m of g.game.moves.slice(0, REPERTOIRE_PLIES)) {
      const key = positionKey(fens[m.ply - 1]);
      // A repeated position counts once per game.
      if (seen.has(key)) continue;
      seen.add(key);
      const node = book.get(key) ?? { mine: m.side === side, moves: [] };
      let row = node.moves.find((x) => x.uci === m.uci);
      if (!row) node.moves.push((row = { uci: m.uci, san: m.san, fen: fens[m.ply], count: 0, points: 0, scored: 0, errors: 0, examples: [] }));
      row.count++;
      if (g.score !== null) {
        row.points += g.score;
        row.scored++;
      }
      const label = g.analysis?.assessments[m.ply - 1]?.label;
      if (m.side === side && (label === "inaccuracy" || label === "mistake" || label === "blunder")) row.errors++;
      row.examples.unshift({ gameId: g.game.id, ply: m.ply });
      book.set(key, node);
    }
  }
  for (const node of book.values()) node.moves.sort((a, b) => b.count - a.count);
  return book;
}

export type OpeningStat = { name: string; eco: string; games: number; points: number; scored: number; accuracy: number | null };
export function openingStats(games: OwnGame[]): OpeningStat[] {
  const out = new Map<string, OpeningStat & { acc: number[] }>();
  for (const g of games) {
    const name = g.opening?.name ?? "Not in the catalogue";
    const row = out.get(name) ?? { name, eco: g.opening?.eco ?? "", games: 0, points: 0, scored: 0, accuracy: null, acc: [] };
    row.games++;
    if (g.score !== null) {
      row.points += g.score;
      row.scored++;
    }
    if (g.accuracy !== null) row.acc.push(g.accuracy);
    out.set(name, row);
  }
  return [...out.values()].map(({ acc, ...r }) => ({ ...r, accuracy: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null })).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}
