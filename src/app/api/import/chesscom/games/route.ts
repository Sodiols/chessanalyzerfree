import { z } from "@/config/zod";
import { chessComUsername } from "@/features/imports/contract";
import { chessComGame, chessComGames } from "@/features/imports/server/chesscom";
import { importRoute } from "@/features/imports/server/route";

const query = z.object({
  username: chessComUsername,
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Choose a month as YYYY-MM."),
  page: z.coerce.number().int().min(1).max(200).default(1),
  game: z.string().regex(/^(live|daily)\/\d{1,20}$/).optional(),
});

/** With `game`, returns that exact game or a not-found error. Without it, one page of the month. */
export const GET = importRoute(query, async ({ username, month, page, game }) => (game ? { game: await chessComGame(username, month, game) } : chessComGames(username, month, page)));
