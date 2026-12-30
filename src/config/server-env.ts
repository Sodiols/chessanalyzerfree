import "server-only";
import { z } from "@/config/zod";

const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined);

/** Server only. Each value unlocks one optional capability and the app works without all of them. */
export const serverEnv = z
  .object({
    /** Used only for the shared provider throttle and for recording a verified Lichess link. */
    supabaseSecretKey: optional,
    /** Contact shown to providers in the User-Agent, e.g. a support address you are happy to publish. */
    providerContact: optional.pipe(z.string().max(120).regex(/^[\x20-\x7e]*$/).optional()),
    lichessClientId: optional.pipe(z.string().max(100).optional()),
  })
  .parse({
    supabaseSecretKey: process.env.SUPABASE_SECRET_KEY,
    providerContact: process.env.PROVIDER_CONTACT,
    lichessClientId: process.env.LICHESS_CLIENT_ID,
  });
