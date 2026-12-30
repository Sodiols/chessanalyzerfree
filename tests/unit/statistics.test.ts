import { describe, expect, it } from "vitest";
import { positionKey, START_FEN, type Side } from "@/domain/game";
import { analyzeGame } from "@/features/analysis/analyze-game";
import { PROFILES } from "@/features/analysis/profiles";
import { buildRepertoire, openingStats } from "@/features/openings/repertoire";
import { applyFilters, clockPressure, conversion, NO_FILTERS, ownGames, phases, record, recurringErrors } from "@/features/statistics/stats";
import { estimateStrength, fit, pools, type RatedGame } from "@/features/statistics/strength";
import { ANNOTATED, FOOLS_MATE } from "../fixtures/games";
import { load, memory, scripted } from "../helpers";

const game = async (pgn: string, side?: Side, extra = {}) => ({ ...(await load(pgn)), playerSide: side, ...extra });

describe("personal statistics", () => {
  it("leaves out games you did not play and study positions", async () => {
    const mine = await game(FOOLS_MATE, "b");
    const own = ownGames([mine, await game(ANNOTATED), await game(ANNOTATED, "w", { completion: "study" })], [], () => null);
    expect(own).toHaveLength(1);
    expect(record(own)).toEqual({ wins: 1, draws: 0, losses: 0, total: 1 });
  });

  it("filters by color, speed, source and date", async () => {
    const own = ownGames([await game(FOOLS_MATE, "b"), await game(ANNOTATED, "w")], [], () => null);
    const count = (f: object) => applyFilters(own, { ...NO_FILTERS, ...f }).length;
    expect([count({}), count({ side: "w" }), count({ speed: "rapid" }), count({ source: "lichess" }), count({ from: "2025-01-01" }), count({ to: "2025-01-01" })]).toEqual([2, 1, 1, 0, 1, 0]);
  });

  it("measures conversion, phases and errors from your side", async () => {
    const g = await game(ANNOTATED, "b");
    const engine = scripted((r) => (r.moves.length >= 8 ? 700 : 0));
    const analysis = await analyzeGame({ engine, cache: memory(), game: g, profile: PROFILES.quick, signal: new AbortController().signal, inBook: () => false });
    const own = ownGames([g], [analysis], () => null);
    expect(conversion(own)).toEqual({ winning: { chances: 0, taken: 0 }, saved: { chances: 1, taken: 0 } });
    const errors = recurringErrors(own);
    expect(errors.reduce((s, e) => s + e.count, 0)).toBe(1);
    expect(errors[0].examples[0]).toEqual({ gameId: g.id, ply: 8 });
    // Black made 16 moves, and 15... Kg8 was forced.
    expect(phases(own).reduce((s, p) => s + p.moves, 0)).toBe(15);
    expect(clockPressure(own).games).toBe(0);
  });
});

describe("repertoire", () => {
  it("adds up transpositions in one position", async () => {
    const own = ownGames([await game(`[White "a"]\n[Result "1-0"]\n1. d4 Nf6 2. c4 e6 1-0`, "w"), await game(`[White "b"]\n[Result "0-1"]\n1. c4 e6 2. d4 Nf6 0-1`, "w")], [], () => ({ eco: "E00", name: "Indian Defense", ply: 4 }));
    const book = buildRepertoire(own, "w");
    expect(book.get(positionKey(START_FEN))!.moves).toHaveLength(2);
    expect(buildRepertoire(own, "b").size).toBe(0);
    expect(openingStats(own)[0]).toMatchObject({ games: 2, points: 1 });
  });
});

/** Deterministic results from a player of known strength. */
function simulate(rating: number, n: number, seed = 7): RatedGame[] {
  let x = seed;
  const random = () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
  return Array.from({ length: n }, () => {
    const opponent = 1200 + random() * 800;
    return { opponent, score: random() < 1 / (1 + 10 ** ((opponent - rating) / 400)) ? 1 : 0 };
  });
}

describe("strength", () => {
  it("recovers a known rating within its own uncertainty", () => {
    const { rating, error } = fit(simulate(1600, 400));
    expect(Math.abs(rating - 1600)).toBeLessThan(2.5 * error);
    expect(error).toBeLessThan(25);
  });
  it("stays finite after only wins", () => {
    expect(fit([{ opponent: 1500, score: 1 }, { opponent: 1500, score: 1 }]).rating).toBeLessThan(2000);
  });
  it("withholds a number without enough games or when held-out games are not predicted", () => {
    expect(estimateStrength(simulate(1600, 29)).status).toBe("too-few");
    // Results unrelated to the opponent's rating carry no information about strength.
    const noise = Array.from({ length: 60 }, (_, i) => ({ opponent: i % 2 ? 1000 : 2000, score: i % 2 ? 0 : 1 }));
    expect(estimateStrength(noise).status).toBe("not-validated");
  });
  it("shows a range when it predicts unseen games", () => {
    const s = estimateStrength(simulate(1700, 200));
    expect(s.status).toBe("estimated");
    if (s.status === "estimated") {
      expect(s.low).toBeLessThan(1700);
      expect(s.high).toBeGreaterThan(1700);
      expect(s.heldOut).toBe(60);
    }
  });
  it("leaves casual games out of performance", async () => {
    const base = await game(FOOLS_MATE, "b", { source: "lichess", timeControl: "600", white: { name: "x", rating: 1500 } });
    const list = (rated?: boolean) => pools(ownGames(Array.from({ length: 6 }, (_, i) => ({ ...base, id: String(i), rated })), [], () => null))[0].performance;
    expect(list()).toBeGreaterThan(1500);
    expect(list(false)).toBeNull();
  });
  it("never mixes sites or time controls, and ignores plain PGN", async () => {
    const base = await game(FOOLS_MATE, "b", { white: { name: "x", rating: 1500 } });
    const own = ownGames([{ ...base, id: "1", source: "lichess", timeControl: "180+0" }, { ...base, id: "2", source: "chesscom", timeControl: "180" }, { ...base, id: "3", source: "lichess", timeControl: "600" }, { ...base, id: "4", timeControl: "600" }], [], () => null);
    expect(pools(own).map((p) => [p.source, p.speed, p.games])).toEqual([["lichess", "blitz", 1], ["chesscom", "blitz", 1], ["lichess", "rapid", 1]]);
  });
});
