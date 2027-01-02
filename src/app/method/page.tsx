import type { Metadata } from "next";
import { Prose } from "@/components/prose";
import engine from "@/config/engine.json";
import { EVAL_VERSION, MIN_COVERAGE, MIN_MOVES, THRESHOLDS as t } from "@/domain/scoring";
import { INTERVALS } from "@/features/training/schedule";

export const metadata: Metadata = { title: "How analysis works", description: "How moves are evaluated, labeled and explained, and what the accuracy number does and does not mean.", alternates: { canonical: "/method" } };

export default function MethodPage() {
  return (
    <Prose title="How analysis works" intro="What the numbers and labels mean, and where they stop being reliable.">
      <h2>The engine</h2>
      <p>Your browser runs {engine.name}. The analysis starts when you open a game and aims for depth 16. A time limit protects slower devices, so the depth that was really reached is always shown. Moves that look like errors or exceptional choices are searched a second time, deeper, with the played move and the alternatives given the same effort.</p>
      <h2>Expected score</h2>
      <p>An evaluation becomes an expected score between 0 and 1 with a fixed curve: an even position is 0.5, and being two pawns ahead is about 0.68. The curve comes from published Lichess data on games between people. It is a practical guide, not the odds of you winning this game.</p>
      <h2>Labels</h2>
      <p>A label depends on how much expected score a move gave up compared with the best move in the same position, seen from the player who moved.</p>
      <ul>
        <li>Excellent: up to {t.excellent}. Good: up to {t.good}. Inaccuracy: up to {t.inaccuracy}.</li>
        <li>Mistake: up to {t.mistake}. Blunder: more than that. Both need the second, deeper search.</li>
        <li>Forced: there was only one legal move.</li>
        <li>Book: the position is in the opening catalogue and the move is not a real loss.</li>
        <li>Great: the only move that held the position.</li>
        <li>Brilliant: material was really given up, and the deeper search confirms it was worth it.</li>
        <li>In a position that is already won or lost, labels stop at Inaccuracy.</li>
      </ul>
      <h2>Accuracy</h2>
      <p>Accuracy combines the average and the harmonic average of all your scored moves, leaving out book and forced ones. It is this app’s own measure (version {EVAL_VERSION}). It appears only with at least {MIN_MOVES} scored moves and {MIN_COVERAGE * 100}% of the game analyzed. Other sites calculate theirs differently, so the numbers cannot be compared.</p>
      <h2>Training</h2>
      <p>An exercise needs a clear answer at depth 20: up to two equally good moves, with everything else at least 0.10 worse. Unclear positions are left out. Solved exercises come back after {INTERVALS.join(", ")} days. A failed one comes back the next day.</p>
      <h2>Limits</h2>
      <ul>
        <li>The engine is a small version built for browsers. It is far stronger than any player, but it can misjudge fortresses and very long plans.</li>
        <li>Two runs can differ slightly near a boundary between two labels.</li>
        <li>Patterns such as forks and pins are named only when they are really on the board. When nothing fits, you see the line alone.</li>
      </ul>
    </Prose>
  );
}
