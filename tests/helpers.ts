import { Chess } from "chess.js";
import { positionsOf } from "@/domain/game";
import { EngineAborted, type ChessEngine, type SearchRequest } from "@/features/analysis/engine/types";
import type { Game } from "@/domain/game";
import { buildGame, splitPgn, toGame } from "@/domain/pgn";
import type { EvalCache } from "@/features/analysis/analyze-game";
import type { Profile } from "@/features/analysis/profiles";
import type { SearchResult } from "@/features/analysis/engine/types";

/** Shallow settings that keep engine tests fast. The app itself only uses STANDARD. */
export const FAST: Profile = { id: "standard", depth: 12, moveTimeMs: 1500, verify: { depth: 14, moveTimeMs: 3000, lines: 2, max: 10 } };

export const load = (pgn: string): Promise<Game> => toGame(buildGame(splitPgn(pgn)[0]), { source: "pgn" });

export const memory = () => {
  const map = new Map<string, SearchResult>();
  return { map, get: async (k: string) => map.get(k), put: async (k: string, v: SearchResult) => void map.set(k, v) } satisfies EvalCache & { map: Map<string, SearchResult> };
};

/** Engine whose score (White's side, centipawns) is a function of the request. It always suggests the first legal move. */
export function scripted(score: (r: SearchRequest) => number, best?: (r: SearchRequest) => string[]): ChessEngine & { calls: SearchRequest[] } {
  const calls: SearchRequest[] = [];
  return {
    build: "scripted",
    calls,
    initialize: async () => {},
    newGame() {},
    stop() {},
    dispose() {},
    async analyzePosition(r) {
      if (r.signal?.aborted) throw new EngineAborted();
      calls.push(r);
      const fen = positionsOf(r.startFen, r.moves.map((uci) => ({ uci }))).at(-1)!;
      const uci = r.searchMoves?.[0] ?? new Chess(fen).moves({ verbose: true })[0].lan;
      return { lines: [{ rank: 1, depth: r.depth, score: { type: "cp", value: r.searchMoves ? score({ ...r, moves: [...r.moves, uci] }) : score(r) }, pv: best?.(r) ?? [uci] }], depth: r.depth, reachedTarget: true, bestMove: uci, elapsedMs: 1 };
    },
  };
}
