import { describe, expect, it } from "vitest";
import { expectedOf, expectedWhite, formatScore, type EngineLine, type PositionEval, type Score } from "@/domain/evaluation";
import { explainMove } from "@/domain/explain";
import { positionsOf, START_FEN, type GameMove } from "@/domain/game";
import { buildGame, splitPgn } from "@/domain/pgn";
import { assessMove, isCritical, moveAccuracy, summarize, type Assessment, type AssessInput } from "@/domain/scoring";
import { detectHanging, detectMotifs, exchangeGain, offersMaterial } from "@/domain/tactics";

const cp = (value: number): Score => ({ type: "cp", value });
const mate = (value: number): Score => ({ type: "mate", value });
const line = (score: Score, ...pv: string[]): EngineLine => ({ rank: 1, depth: 16, score, pv });
const at = (ply: number, l: EngineLine): PositionEval => ({ ply, depth: 16, reachedTarget: true, lines: [l] });

/** Builds one move from a position with the given evaluations. */
function judge(fen: string, san: string, before: EngineLine, after: EngineLine | null, extra: Partial<AssessInput> = {}): Assessment {
  const game = buildGame(splitPgn(`[SetUp "1"]\n[FEN "${fen}"]\n1. ${san} *`)[0]);
  const fens = positionsOf(game.startFen, game.moves);
  return assessMove({ move: game.moves[0], fenBefore: fens[0], fenAfter: fens[1], before: at(0, before), after: after ? at(1, after) : undefined, inBook: false, ...extra });
}
const verified = (best: EngineLine, played: EngineLine, ...others: EngineLine[]) => ({ ply: 1, depth: 18, lines: [best, ...others], played });
const BLACK_START = START_FEN.replace(" w ", " b ");

describe("expected score", () => {
  it("is symmetric between the players and saturates at mate", () => {
    expect(expectedWhite(cp(0))).toBe(0.5);
    expect(expectedOf(cp(150), "w") + expectedOf(cp(150), "b")).toBeCloseTo(1);
    expect(expectedOf(mate(-3), "b")).toBe(1);
    expect(expectedOf(mate(-3), "w")).toBe(0);
  });
  it("prints pawns and mates differently", () => {
    expect(formatScore(cp(-135))).toBe("−1.35");
    expect(formatScore(mate(-4))).toBe("-M4");
  });
});

describe("labels", () => {
  it("measures loss from the mover's side for both colors", () => {
    const white = judge(START_FEN, "a4", line(cp(40), "e2e4"), line(cp(-160), "e7e5"));
    const black = judge(BLACK_START, "a5", line(cp(-40), "e7e5"), line(cp(160), "e2e4"));
    expect(white.loss).toBeCloseTo(black.loss!, 10);
    expect(white.loss).toBeGreaterThan(0.1);
  });

  it("needs a second search before a strong label", () => {
    const before = line(cp(40), "e2e4");
    const after = line(cp(-400), "e7e5");
    expect(judge(START_FEN, "a4", before, after).label).toBe("inaccuracy");
    const v = verified(before, line(cp(-400), "a2a4", "e7e5"));
    expect(judge(START_FEN, "a4", before, after, { verification: v })).toMatchObject({ label: "blunder", confidence: "verified" });
    expect(judge(START_FEN, "a4", before, after, { verification: verified(before, line(cp(20), "a2a4")) }).label).toBe("excellent");
  });

  it("treats an equally strong alternative as fine", () => {
    expect(judge(START_FEN, "d4", line(cp(30), "e2e4"), line(cp(28), "d7d5")).label).toBe("excellent");
    expect(judge(START_FEN, "d4", line(cp(30), "e2e4"), line(cp(35), "d7d5"))).toMatchObject({ loss: 0, label: "best" });
  });

  it("does not turn a missing search into an error", () => {
    expect(judge(START_FEN, "a4", line(cp(30), "e2e4"), null)).toMatchObject({ loss: null, label: null, confidence: "none" });
  });

  it("marks shallow searches as limited", () => {
    const g = judge(START_FEN, "a4", line(cp(30), "e2e4"), line(cp(-300), "e7e5"), { before: { ...at(0, line(cp(30), "e2e4")), reachedTarget: false } });
    expect(g).toMatchObject({ confidence: "limited", label: "inaccuracy" });
  });

  it("labels a single legal move as forced", () => {
    expect(judge("k7/8/1Q6/8/8/8/8/K7 b - - 0 1".replace("1Q6", "8").replace("k7/8", "k7/7R"), "Kb8", line(cp(900), "a8b8"), line(cp(900), "h7h1")).label).toBe("forced");
  });

  it("uses Book only while the move is not a real loss", () => {
    const ok = judge(START_FEN, "e4", line(cp(30), "d2d4"), line(cp(25), "e7e5"), { inBook: true });
    const trap = judge(START_FEN, "g4", line(cp(30), "e2e4"), line(cp(-250), "d7d5"), { inBook: true });
    expect(ok.label).toBe("book");
    expect(trap.label).not.toBe("book");
  });

  it("caps labels once the game is decided", () => {
    const best = line(cp(1500), "d1h5");
    const winning = judge(START_FEN, "a4", best, line(cp(700), "e7e5"), { verification: verified(best, line(cp(700), "a2a4")) });
    expect(["good", "inaccuracy", "excellent"]).toContain(winning.label);
    const losing = judge(START_FEN, "a4", line(cp(-900), "e2e4"), line(mate(-2), "e7e5"), { verification: verified(line(cp(-900), "e2e4"), line(mate(-2), "a2a4", "e7e5")) });
    expect(losing.label).not.toBe("blunder");
    expect(losing.allowedMate).toBe(true);
    expect(isCritical(losing)).toBe(false);
  });

  it("flags a missed mate without converting it to centipawns, and ignores a longer mate", () => {
    const missed = judge(START_FEN, "a4", line(mate(2), "d1h5"), line(cp(600), "e7e5"));
    expect(missed.missedMate).toBe(true);
    const slower = judge(START_FEN, "a4", line(mate(2), "d1h5"), line(mate(5), "e7e5"));
    expect(slower).toMatchObject({ missedMate: false, loss: 0, label: "best" });
  });

  it("scores checkmate as a perfect move even if the engine listed another mate", () => {
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2";
    const game = buildGame(splitPgn(`[SetUp "1"]\n[FEN "${fen}"]\n2... Qh4# 0-1`)[0]);
    const fens = positionsOf(fen, game.moves);
    const a = assessMove({ move: game.moves[0], fenBefore: fens[0], fenAfter: fens[1], before: at(0, line(cp(-900), "a7a6")), inBook: false });
    expect(a).toMatchObject({ loss: 0, label: "best", confidence: "verified" });
  });

  it("tags a missed opportunity separately from the label", () => {
    const previous = { loss: 0.3 } as Assessment;
    const best = line(cp(500), "e2e4");
    const a = judge(START_FEN, "a4", best, line(cp(0), "e7e5"), { previous, verification: verified(best, line(cp(0), "a2a4", "e7e5")) });
    expect(a).toMatchObject({ missedOpportunity: true, label: "blunder" });
  });

  it("calls an only move great, but not an obvious recapture", () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq - 0 3";
    const best = line(cp(20), "e5d4", "f3d4");
    const v = verified(best, best, { ...line(cp(260), "a7a6"), rank: 2 });
    expect(judge(fen.replace("0 3", "0 1"), "exd4", best, line(cp(20), "f3d4"), { verification: v, move: { ply: 1, side: "b", moveNumber: 1, san: "exd4", uci: "e5d4" } as GameMove }).label).toBe("great");
    const previous = { loss: 0, played: line(cp(20), "c3d4") } as Assessment;
    expect(judge(fen.replace("0 3", "0 1"), "exd4", best, line(cp(20), "f3d4"), { previous, verification: v }).label).toBe("best");
  });

  it("requires compensation, not just a sacrifice, for brilliant", () => {
    // Bxf7+ gives up a bishop for a pawn.
    const fen = "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
    const pv = ["c4f7", "e8f7", "f3e5", "c6e5", "d2d4", "c5b6"];
    const sound = line(cp(120), ...pv);
    const other = { ...line(cp(20), "e1g1"), rank: 2 };
    expect(judge(fen, "Bxf7+", sound, line(cp(120), "e8f7"), { verification: verified(sound, sound, other) }).label).toBe("brilliant");
    const unsound = line(cp(-250), ...pv);
    expect(judge(fen, "Bxf7+", other, line(cp(-250), "e8f7"), { verification: verified({ ...other, rank: 1 }, unsound) }).label).toBe("blunder");
  });
});

describe("accuracy", () => {
  const a = (loss: number | null, label: Assessment["label"] = "good") => ({ side: "w", loss, label }) as Assessment;
  it("is withheld without enough moves or coverage", () => {
    expect(summarize([a(0), a(0), a(0)], "w").accuracy).toBeNull();
    expect(summarize([...Array(7).fill(a(0)), ...Array(3).fill(a(null, null))], "w").accuracy).toBeNull();
  });
  it("leaves out book and forced moves and responds to errors", () => {
    const perfect = summarize([...Array(8).fill(a(0)), a(0.5, "forced"), a(0, "book")], "w");
    expect(perfect).toMatchObject({ accuracy: 100, eligible: 8 });
    const flawed = summarize([...Array(8).fill(a(0)), a(0.4, "blunder")], "w").accuracy!;
    expect(flawed).toBeLessThan(90);
    expect(flawed).toBeGreaterThan(50);
    expect(moveAccuracy(0.2)).toBeLessThan(moveAccuracy(0.1));
  });
});

describe("tactics", () => {
  it("counts exchanges on a square", () => {
    expect(exchangeGain("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1", "d5")).toBe(1);
    expect(exchangeGain("4k3/8/4p3/3p4/8/8/8/3QK3 w - - 0 1", "d5")).toBe(0);
  });
  it("names a fork only when the targets are worth taking and the piece is safe", () => {
    const fen = "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1";
    expect(detectMotifs(fen, "b5c7").map((m) => m.kind)).toEqual(["fork"]);
    expect(detectMotifs("r2qk3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")).toEqual([]);
  });
  it("finds absolute pins and discovered attacks", () => {
    expect(detectMotifs("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "f1b5").map((m) => m.kind)).toEqual(["pin"]);
    expect(detectMotifs("3qk3/8/8/8/3N4/8/8/3RK3 w - - 0 1", "d4b3").map((m) => m.kind)).toContain("discovered");
    expect(detectMotifs(START_FEN, "e2e4")).toEqual([]);
  });
  it("sees a hung piece but not an even trade", () => {
    const fen = "4k3/8/8/8/3p4/8/2N5/4K3 w - - 0 1";
    expect(detectHanging(fen, "c2e3", "d4e3")?.kind).toBe("hanging");
    expect(offersMaterial(fen, "c2e3")).toBe(true);
    expect(detectHanging("4k3/3p4/4n3/8/3N4/8/8/4K3 w - - 0 1", "d4e6", "d7e6")).toBeNull();
  });
});

describe("explanations", () => {
  it("offers the alternative from the position before the move, never the opponent's reply", () => {
    const before = line(cp(40), "e2e4", "e7e5");
    const played = line(cp(-300), "g2g4", "d7d5", "h2h3");
    const a = judge(START_FEN, "g4", before, line(cp(-300), "d7d5"), { verification: verified(before, played) });
    const e = explainMove({ ply: 1, side: "w", moveNumber: 1, san: "g4", uci: "g2g4" }, START_FEN, a);
    expect(e.headline).toBe("Blunder: e4 was better than g4.");
    expect(e.better).toMatchObject({ san: "e4", text: "1. e4 e5" });
    expect(e.reply).toMatchObject({ san: "d5", text: "1. g4 d5 2. h3" });
  });
  it("drops illegal engine moves instead of showing them", () => {
    const bad = line(cp(40), "e2e4", "e2e4");
    const a = judge(START_FEN, "g4", bad, line(cp(-300), "d7d5"));
    expect(explainMove({ ply: 1, side: "w", moveNumber: 1, san: "g4", uci: "g2g4" }, START_FEN, a).better!.line).toEqual(["e2e4"]);
  });
});
