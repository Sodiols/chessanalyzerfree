/** The only place the product name lives. Rename the product here. The drawn logo is in brand.json. */
export const site = {
  name: "Plytrace",
  tagline: "Replay your game. Find the turning point.",
  description:
    "Import a finished game from Chess.com, Lichess or a PGN, see the quality of every move on the board with Stockfish in your browser, and retry the positions that mattered.",
  sourceUrl: process.env.NEXT_PUBLIC_SOURCE_URL ?? "",
} as const;
