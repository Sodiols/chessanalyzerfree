import { z } from "@/config/zod";
import { lichessUsername } from "@/features/imports/contract";
import { lichessGames } from "@/features/imports/server/lichess";
import { importRoute } from "@/features/imports/server/route";

const time = z.coerce.number().int().positive().optional();
export const GET = importRoute(z.object({ username: lichessUsername, until: time, since: time }), ({ username, until, since }) => lichessGames(username, { until, since }));
