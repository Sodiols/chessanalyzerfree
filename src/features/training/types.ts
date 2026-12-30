import type { Side } from "@/domain/game";

/** One decision for the player, then the verified defence that leads to the next decision. */
export type SolutionStep = {
  /** Every move that is accepted here. The first is the engine's choice. */
  accept: string[];
  /** The opponent's strongest answer to each accepted move. Absent at the end of the line. */
  replies: Record<string, string>;
};

export type { Theme } from "@/domain/themes";
import type { Theme } from "@/domain/themes";

export type Puzzle = {
  id: string;
  gameId: string;
  /** The error happened on this ply. The puzzle starts from the position before it. */
  ply: number;
  fen: string;
  side: Side;
  playedSan: string;
  theme: Theme;
  phase: "opening" | "middlegame" | "endgame";
  loss: number;
  solution: SolutionStep[];
  verification: { engineBuild: string; evalVersion: string; depth: number; lines: number; margin: number };
  confidence: "high" | "medium";
  createdAt: string;
};

export type Attempt = {
  /** Created when the exercise is shown, so submitting twice stores one attempt. */
  id: string;
  puzzleId: string;
  at: string;
  outcome: "first-try" | "with-help" | "failed";
  hints: number;
  tries: number;
};

export type Schedule = { puzzleId: string; stage: number; due: string; lastAttemptId: string; lastAt: string };
