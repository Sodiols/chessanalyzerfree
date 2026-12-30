"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading, Notice } from "@/components/ui/state";
import { positionsOf } from "@/domain/game";
import { ShareButton } from "@/features/accounts/share-dialog";
import { loadBook, type Opening } from "@/features/openings/book";
import { ExportButtons } from "@/features/reports/export-dialog";
import { ReportView } from "@/features/reports/report-view";
import { KEEP_ALL, makeSnapshot } from "@/features/reports/snapshot";
import { useTable } from "@/features/storage/provider";

export function LocalReport() {
  const id = useSearchParams().get("game");
  const games = useTable("games");
  const analyses = useTable("analyses");
  const game = games?.find((g) => g.id === id);
  const analysis = analyses?.find((a) => a.gameId === id) ?? null;
  const [opening, setOpening] = useState<Opening | null>(null);
  useEffect(() => {
    if (game) void loadBook().then((book) => setOpening(book.find(positionsOf(game.startFen, game.moves)))).catch(() => {});
  }, [game]);
  const snapshot = useMemo(() => game && makeSnapshot(game, analysis, opening, KEEP_ALL), [game, analysis, opening]);
  if (!games || !analyses) return <Loading />;
  if (!game || !snapshot) {
    return (
      <EmptyState title="This game is not saved here" action={<Button asChild variant="primary"><Link href="/analyzer">Import a game</Link></Button>}>
        Reports are made from games in this browser. Import the game again to see its report.
      </EmptyState>
    );
  }
  return (
    <div className="pt-8 pb-10">
      <div className="no-print mb-8 flex flex-wrap gap-2">
        <Button asChild>
          <Link href={`/analyzer?game=${encodeURIComponent(game.id)}`}>Open in analyzer</Link>
        </Button>
        <ExportButtons game={game} analysis={analysis} opening={opening} />
        <ShareButton game={game} analysis={analysis} opening={opening} />
      </div>
      {!analysis && <Notice className="no-print mb-6">This game has not been analyzed yet, so the report only holds the moves.</Notice>}
      <ReportView snapshot={snapshot} />
    </div>
  );
}
