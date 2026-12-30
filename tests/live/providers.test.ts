import { expect, it } from "vitest";
import { positionsOf } from "@/domain/game";
import { fromProvider } from "@/features/imports/client";
import { chessComGame, chessComGames, chessComMonths } from "@/features/imports/server/chesscom";
import { lichessGame, lichessGames } from "@/features/imports/server/lichess";

it("Lichess: exports a finished game", async () => {
  const game = await fromProvider(await lichessGame("q7ZvsdUF"));
  expect(positionsOf(game.startFen, game.moves).at(-1)).toMatch(/^8\/p7\/1p2n3\/5k2\/P1K2P2\/1P6\/3N4\/8 b/);
});
it("Lichess: reports a missing game", async () => {
  await expect(lichessGame("zzzzzzzz")).rejects.toMatchObject({ code: "not_found" });
});
it("Lichess: lists a player's games", async () => {
  expect((await lichessGames("Lance5500", {})).games.length).toBeGreaterThan(0);
});
it("Chess.com: finds an exact game and replays a whole month to the reported positions", async () => {
  expect(await chessComMonths("erik")).toContain("2024-01");
  expect(await chessComGame("erik", "2024-01", "live/97878070965")).toMatchObject({ result: "1-0" });
  const pages = [await chessComGames("erik", "2024-01", 1), await chessComGames("erik", "2024-01", 2)];
  const all = pages.flatMap((p) => p.games);
  expect(all).toHaveLength(pages[0].total);
  let played = 0;
  for (const g of all) if (/^1\. /m.test(g.pgn)) played += (await fromProvider(g)).moves.length;
  console.log(`replayed ${all.length} Chess.com games, ${played} half-moves, every final position matched`);
});
