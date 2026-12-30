import { useEffect, useMemo, useState } from "react";
import { positionsOf } from "@/domain/game";
import { loadBook, type Book } from "@/features/openings/book";
import { useTable } from "@/features/storage/provider";
import { ownGames } from "./stats";

export function useOwnGames() {
  const games = useTable("games");
  const analyses = useTable("analyses");
  const [book, setBook] = useState<Book | null | "failed">(null);
  useEffect(() => {
    loadBook().then(setBook, () => setBook("failed"));
  }, []);
  const own = useMemo(
    () => (games && analyses && book ? ownGames(games, analyses, (g) => (book === "failed" ? null : book.find(positionsOf(g.startFen, g.moves.slice(0, 60))))) : undefined),
    [games, analyses, book],
  );
  return { games, own };
}
