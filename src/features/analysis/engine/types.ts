import type { EngineLine } from "@/domain/evaluation";

export type SearchRequest = {
  startFen: string;
  /** Full UCI history to the position, so the engine sees repetitions. */
  moves: string[];
  depth: number;
  moveTimeMs: number;
  multiPv: number;
  /** Restricts the root to these moves. */
  searchMoves?: string[];
  /** Stockfish's own Skill Level, 0 to 20. Only a computer opponent sets it. Left out, the engine plays and judges at full strength. */
  skill?: number;
  signal?: AbortSignal;
};

export type SearchResult = {
  lines: EngineLine[];
  depth: number;
  reachedTarget: boolean;
  bestMove: string | null;
  elapsedMs: number;
};

export type EngineProgress = { depth: number; lines: EngineLine[] };

/** A future remote engine implements the same contract. */
export interface ChessEngine {
  readonly build: string;
  initialize(): Promise<void>;
  analyzePosition(request: SearchRequest, onProgress?: (progress: EngineProgress) => void): Promise<SearchResult>;
  /** Marks a new game so the engine clears what it remembers. */
  newGame(): void;
  stop(): void;
  dispose(): void;
}

export class EngineAborted extends Error {
  constructor() {
    super("The search was cancelled.");
    this.name = "EngineAborted";
  }
}

export class EngineFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineFailure";
  }
}
