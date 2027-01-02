import { afterAll, describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { START_FEN, uciToMove } from "@/domain/game";
import { StockfishEngine } from "@/features/analysis/engine/stockfish";
import { makeBook } from "@/features/openings/book";
import openings from "@/features/openings/openings.json";
import { toFen } from "@/features/studio/editor/draft";
import { LEVELS } from "@/features/studio/engine/levels";
import { CATEGORIES, generate, USES_ENGINE, type Category } from "@/features/studio/generator/generate";
import { checkPosition } from "@/features/studio/validation/check";
import { nodeEngine } from "../node-engine";

const book = makeBook(openings as never);
/** Repeatable numbers, so a failure can be looked at again. */
const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("generated positions", () => {
  const none = async () => Promise.reject(new Error("This category must not start the engine."));
  const simple = (Object.keys(CATEGORIES) as Category[]).filter((c) => !USES_ENGINE.includes(c));
  it.each(simple)("%s: always playable, with the right pieces, and without the engine", async (category) => {
    for (let seed = 1; seed <= 12; seed++) {
      const { draft } = await generate(category, { random: dice(seed), inBook: book.has, engine: none });
      expect(checkPosition(draft).status).toBe("playable");
      const letters = new Set(toFen(draft).split(" ")[0].toLowerCase().replace(/[^a-z]/g, ""));
      if (category === "opening") expect(book.has(toFen(draft))).toBe(true);
      const only = { pawns: "kp", rooks: "kpr", queens: "kpq", minor: "kpnb" }[category as string];
      if (only) for (const letter of letters) expect(only).toContain(letter);
    }
  });
});

describe("the real engine", () => {
  const engine = nodeEngine();
  afterAll(() => engine.dispose());

  it("offers a checkmate only after solving it", async () => {
    for (const seed of [1, 2]) {
      const { draft, puzzle } = await generate("mate", { random: dice(seed), inBook: book.has, engine: async () => engine });
      const chess = new Chess(toFen(draft));
      expect(chess.turn()).toBe(puzzle!.side);
      for (const uci of puzzle!.line) chess.move(uciToMove(uci));
      expect(chess.isCheckmate()).toBe(true);
      expect(puzzle!.line).toHaveLength(puzzle!.moves * 2 - 1);
    }
  });

  it("plays a middlegame that is legal from the first move", async () => {
    const { draft } = await generate("middlegame", { random: dice(3), inBook: book.has, engine: async () => engine });
    expect(checkPosition(draft).status).toBe("playable");
    expect(draft.fullmove).toBeGreaterThan(9);
  });

  it("answers legally at every level, and quickly", async () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3";
    for (const { id, skill, depth, moveTimeMs } of LEVELS) {
      const { bestMove, elapsedMs } = await engine.analyzePosition({ startFen: fen, moves: [], depth, moveTimeMs, multiPv: 1, skill });
      expect(new Chess(fen).moves({ verbose: true }).map((m) => m.lan), `level ${id}`).toContain(bestMove);
      expect(elapsedMs).toBeLessThan(moveTimeMs + 1500);
    }
  });
});

it("sends the skill only when it changes, and returns to full strength for analysis", async () => {
  const sent: string[] = [];
  const engine = new StockfishEngine(() => {
    const worker = {
      onmessage: null as ((e: { data: string }) => void) | null,
      terminate() {},
      postMessage(text: string) {
        sent.push(text);
        const answer = text === "uci" ? "uciok" : text === "isready" ? "readyok" : text.startsWith("go") ? "bestmove e2e4" : "";
        if (answer) queueMicrotask(() => worker.onmessage?.({ data: answer }));
      },
    };
    return worker as unknown as Worker;
  });
  const ask = (skill?: number) => engine.analyzePosition({ startFen: START_FEN, moves: [], depth: 1, moveTimeMs: 10, multiPv: 1, skill });
  for (const skill of [undefined, 3, 3, undefined]) await ask(skill);
  expect(sent.filter((s) => s.includes("Skill"))).toEqual(["setoption name Skill Level value 3", "setoption name Skill Level value 20"]);
  engine.dispose();
});
