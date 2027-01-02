import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { explainMove } from "@/domain/explain";
import { formatLine, lineToSan, positionsOf, type Game } from "@/domain/game";
import type { Assessment } from "@/domain/scoring";
import type { SolutionStep } from "./types";

export function solutionLine(solution: SolutionStep[]): string[] {
  return solution.flatMap((s, i) => [s.accept[0], ...(s.replies[s.accept[0]] && i < solution.length - 1 ? [s.replies[s.accept[0]]] : [])]);
}

/** Shown after the attempt: the line, why the game move was worse, and the way back to the game. */
export function Reveal({ game, ply, assessment, fen, solution, action }: { game: Game; ply: number; assessment?: Assessment; fen: string; solution: SolutionStep[]; action?: ReactNode }) {
  const move = game.moves[ply - 1];
  const others = solution[0].accept.slice(1);
  const e = assessment && explainMove(move, positionsOf(game.startFen, game.moves.slice(0, ply - 1)).at(-1)!, assessment);
  return (
    <div className="space-y-3">
      <p className="figures">Solution: {formatLine(fen, solutionLine(solution))}</p>
      {others.length > 0 && <p className="text-soft">{others.map((uci) => lineToSan(fen, [uci])[0]).join(" and ")} is equally good.</p>}
      <p>In the game you played {move.san}.</p>
      {e && e.points.length > 0 && (
        <ul className="space-y-1 text-soft">
          {e.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2 pt-2">
        {action}
        {/* The exercise ends after the answer. This plays the whole game on from the same position. */}
        <Button asChild>
          <Link href={`/analyzer?game=${encodeURIComponent(game.id)}&ply=${ply}&side=${move.side}&play=retry`}>Play it out</Link>
        </Button>
        <Button asChild>
          <Link href={`/analyzer?game=${encodeURIComponent(game.id)}&ply=${ply}`}>See it in the game</Link>
        </Button>
      </div>
    </div>
  );
}
