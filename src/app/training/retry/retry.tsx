"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading } from "@/components/ui/state";
import { expectedOf } from "@/domain/evaluation";
import { positionsOf } from "@/domain/game";
import { isCritical } from "@/domain/scoring";
import { cachedSearch } from "@/features/analysis/analyze-game";
import { useEngine } from "@/features/analysis/use-game-analysis";
import { useStore, useTable } from "@/features/storage/provider";
import { evalCache } from "@/features/storage/store";
import { Exercise } from "@/features/training/exercise";
import { EQUIVALENT, PUZZLE_SEARCH } from "@/features/training/generate";
import { Reveal } from "@/features/training/reveal";

/** Any position from a game can be tried again, even when it is too open to become a scored exercise. */
export function Retry() {
  const query = useSearchParams();
  const store = useStore();
  const games = useTable("games");
  const analyses = useTable("analyses");
  const getEngine = useEngine();
  const [round, setRound] = useState(0);
  if (!store || !games || !analyses) return <Loading />;
  const ply = Number(query.get("ply"));
  const game = games.find((g) => g.id === query.get("game"));
  const analysis = analyses.find((a) => a.gameId === game?.id);
  const assessment = analysis?.assessments[ply - 1];
  if (!game || !analysis || !assessment?.best) {
    return (
      <EmptyState title="This position is not available" action={<Button asChild variant="primary"><Link href="/analyzer">Open the analyzer</Link></Button>}>
        Analyze the game first, then choose “Try again” on one of its mistakes.
      </EmptyState>
    );
  }
  const side = assessment.side;
  const root = game.moves.slice(0, ply - 1).map((m) => m.uci);
  const fen = positionsOf(game.startFen, game.moves.slice(0, ply - 1)).at(-1)!;
  const best = assessment.best;
  const known = analysis.verifications.find((v) => v.ply === ply)?.lines ?? [best];
  const good = known.filter((l) => expectedOf(best.score, side) - expectedOf(l.score, side) <= EQUIVALENT).map((l) => l.pv[0]);
  const solution = [{ accept: [best.pv[0], ...good.filter((m) => m !== best.pv[0])], replies: {} }];

  /** Compares an unlisted move with the best one from the same position and to the same budget. */
  const judge = async (uci: string) => {
    const engine = await getEngine();
    const search = async (move: string) => (await cachedSearch(engine, evalCache(store), { startFen: game.startFen, moves: root, depth: 16, moveTimeMs: PUZZLE_SEARCH.moveTimeMs / 2, multiPv: 1, searchMoves: [move] })).lines[0];
    const [mine, top] = [await search(uci), await search(best.pv[0])];
    return !!mine && !!top && expectedOf(top.score, side) - expectedOf(mine.score, side) <= EQUIVALENT;
  };
  const following = analysis.assessments.find((a) => a.ply > ply && a.side === side && isCritical(a) && (a.loss ?? 0) > 0.05);
  return (
    <div className="pt-8 pb-10">
      <h1 className="mb-5 text-lg">Retry this position</h1>
      <Exercise
        key={`${game.id}:${ply}:${round}`}
        fen={fen}
        side={side}
        solution={solution}
        judge={judge}
        success="retry"
        onFinish={() => {}}
        reveal={() => (
          <Reveal
            game={game}
            ply={ply}
            fen={fen}
            solution={solution}
            assessment={assessment}
            action={
              <>
                {following && (
                  <Button asChild variant="primary">
                    <Link href={`/training/retry?game=${encodeURIComponent(game.id)}&ply=${following.ply}`}>Next key position</Link>
                  </Button>
                )}
                <Button onClick={() => setRound(round + 1)}>Try it again</Button>
              </>
            }
          />
        )}
      />
    </div>
  );
}
