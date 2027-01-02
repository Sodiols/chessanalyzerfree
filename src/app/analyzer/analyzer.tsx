"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loading, Notice, PageHeader } from "@/components/ui/state";
import { KINDS, type Kind } from "@/features/continue/challenges";
import { PracticeList } from "@/features/continue/practice-list";
import { Workspace, type Opened } from "@/features/analysis/workspace";
import { GameTable } from "@/features/statistics/game-table";
import { ImportPanel } from "@/features/imports/import-panel";
import { useStore, useTable } from "@/features/storage/provider";

export function Analyzer() {
  const params = useSearchParams();
  const store = useStore();
  const games = useTable("games");
  const id = params.get("game");
  if (!store || !games) return <Loading>Opening your games…</Loading>;
  const game = id ? games.find((g) => g.id === id) : undefined;
  if (game) {
    const [side, play, challenge] = [params.get("side"), params.get("play"), params.get("challenge")];
    const opened: Opened = {
      ply: Number(params.get("ply")) || 0,
      side: side === "w" || side === "b" ? side : undefined,
      tab: params.get("tab") ?? undefined,
      scroll: Number(params.get("scroll")) || 0,
      play: play === "here" || play === "retry" ? play : undefined,
      challenge: challenge && challenge in KINDS ? (challenge as Kind) : undefined,
    };
    return <Workspace key={game.id} game={game} store={store} opened={opened} />;
  }
  return (
    <div className="mx-auto max-w-3xl pb-16">
      <PageHeader title="Open a game">Bring a finished game from Chess.com, Lichess or any PGN file.</PageHeader>
      {id && (
        <Notice className="mb-5">
          That game is not saved in this browser. Import it again to open it here.
        </Notice>
      )}
      <ImportPanel />
      {games.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-3 text-xl">Recent games</h2>
          <GameTable games={games} limit={10} />
          {games.length > 10 && (
            <Link href="/dashboard" className="mt-3 inline-block underline underline-offset-4">
              See all {games.length} games
            </Link>
          )}
        </section>
      )}
      <div className="mt-12">
        <PracticeList />
      </div>
    </div>
  );
}
