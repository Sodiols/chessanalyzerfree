import { z } from "@/config/zod";
import { lichessGame } from "@/features/imports/server/lichess";
import { importRoute } from "@/features/imports/server/route";

export const GET = importRoute(z.object({ id: z.string().regex(/^[A-Za-z0-9]{8}$/, "Lichess game IDs have 8 letters or numbers.") }), async ({ id }) => ({ game: await lichessGame(id) }));
