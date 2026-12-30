/** The only place the product name lives. Rename the product here. */
export const site = {
  name: "Chess Analysis",
  tagline: "Find the moves that decided your game, then play them again.",
  description:
    "Import a finished game from Chess.com, Lichess or a PGN, analyze it with Stockfish in your browser, and retry the positions that mattered.",
  sourceUrl: process.env.NEXT_PUBLIC_SOURCE_URL ?? "",
} as const;
