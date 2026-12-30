import { z } from "@/config/zod";
import { chessComUsername } from "@/features/imports/contract";
import { chessComMonths } from "@/features/imports/server/chesscom";
import { importRoute } from "@/features/imports/server/route";

export const GET = importRoute(z.object({ username: chessComUsername }), async ({ username }) => ({ months: await chessComMonths(username) }));
