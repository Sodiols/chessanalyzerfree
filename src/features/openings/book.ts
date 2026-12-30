import { positionKey } from "@/domain/game";

type Dataset = { source: string; commit: string; positions: Record<string, [string, string]>; through: string[] };
export type Opening = { eco: string; name: string; ply: number };
export type Book = { has: (fen: string) => boolean; find: (fens: string[]) => Opening | null; version: string };

let loading: Promise<Book> | null = null;

/** Loaded on demand because the dataset is large. */
export function loadBook(): Promise<Book> {
  return (loading ??= import("./openings.json").then((m) => makeBook(m.default as unknown as Dataset)).catch((error) => {
    loading = null;
    throw error;
  }));
}

export function makeBook(data: Dataset): Book {
  const through = new Set(data.through);
  return {
    version: data.commit.slice(0, 8),
    has: (fen) => positionKey(fen) in data.positions || through.has(positionKey(fen)),
    /** The deepest named position reached, so transpositions resolve to where the game ended up. */
    find: (fens) => {
      for (let ply = Math.min(fens.length - 1, 60); ply > 0; ply--) {
        const hit = data.positions[positionKey(fens[ply])];
        if (hit) return { eco: hit[0], name: hit[1], ply };
      }
      return null;
    },
  };
}
