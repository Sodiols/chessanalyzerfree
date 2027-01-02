import type { Game } from "../../src/domain/game";
import type { GameAnalysis } from "../../src/features/analysis/analyze-game";
import { EVAL_VERSION, type Label } from "../../src/domain/scoring";
import { buildGame, splitPgn } from "../../src/domain/pgn";
import engine from "../../src/config/engine.json" with { type: "json" };

/** Hand-written labels for tests and recordings. They are not engine verdicts, and nothing in src imports this file. */
const FIXTURES = {
  /** Every label once, in the order of the design table, then castling on both sides. */
  labels: { moves: "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. Nxe5 Qd4 6. O-O Bd6 7. Nf3 Bg4 8. Nxd4 O-O-O", labels: ["book", "forced", "good", "excellent", "best", "great", "brilliant", "inaccuracy", "mistake", "blunder", "best", "good", "best", "excellent", "best", "blunder"] },
  /** Badges on all four corners. */
  corners: { fen: "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", moves: "1. Rxa8+ Kf7 2. Rhxh8 Kg7 3. Rh1 Kg6 4. Ra1", labels: ["brilliant", "good", "brilliant", "good", "brilliant", "good", "brilliant"] },
  /** En passant, then a promotion to a knight. */
  special: { fen: "8/P2p3k/8/4P3/8/8/8/K7 b - - 0 1", moves: "1... d5 2. exd6 Kg7 3. a8=N", labels: ["mistake", "brilliant", "good", "great"] },
  check: { moves: "1. e4 f6 2. Qh5+ g6", labels: ["book", "mistake", "best", "forced"] },
  mate: { moves: "1. e4 e5 2. Qh5 Ke7 3. Qxe5#", labels: ["book", "book", "good", "blunder", "best"] },
  draw: { moves: "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8", labels: ["book", "book", "good", "good", "good", "good", "good", "good"], result: "1/2-1/2" },
} satisfies Record<string, { fen?: string; moves: string; labels: Label[]; result?: string }>;

export type FixtureName = keyof typeof FIXTURES;

export function labelled(name: FixtureName, id = `fixture:${name}`): { game: Game; analysis: GameAnalysis } {
  const { moves, labels, fen, result } = { fen: undefined, result: "1-0", ...FIXTURES[name] };
  const headers = `[White "Fixture White"]\n[Black "Fixture Black"]\n[Result "${result}"]\n${fen ? `[SetUp "1"]\n[FEN "${fen}"]\n` : ""}`;
  const draft = buildGame(splitPgn(`${headers}\n${moves} ${result}`)[0]);
  const game: Game = { ...draft, playerSide: "w", id, source: "pgn", importedAt: "2026-01-01T00:00:00.000Z" };
  const LOSS: Partial<Record<Label, number>> = { inaccuracy: 0.08, mistake: 0.15, blunder: 0.4, good: 0.04, excellent: 0.01 };
  const evals = Array.from({ length: game.moves.length + 1 }, (_, ply) => {
    const next = game.moves[ply];
    return { ply, depth: 12, reachedTarget: true, lines: next ? [{ rank: 1, depth: 12, score: { type: "cp" as const, value: ply * 15 }, pv: [next.uci] }] : [] };
  });
  return {
    game,
    analysis: {
      gameId: id,
      profile: "standard",
      engineBuild: engine.build,
      evalVersion: EVAL_VERSION,
      status: "complete",
      evals,
      verifications: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
      assessments: game.moves.map((m, i) => ({
        ply: m.ply,
        side: m.side,
        label: labels[i],
        loss: LOSS[labels[i]] ?? 0,
        best: evals[i].lines[0],
        played: evals[i].lines[0],
        confidence: "verified",
        missedOpportunity: false,
        missedMate: false,
        allowedMate: false,
        phase: "opening",
      })),
    },
  };
}
