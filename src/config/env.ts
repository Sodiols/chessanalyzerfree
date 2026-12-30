import { z } from "@/config/zod";

const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined);

const publicSchema = z
  .object({
    supabaseUrl: optional.pipe(z.url().optional()),
    supabaseKey: optional,
    siteUrl: optional.pipe(z.url().optional()),
  })
  .refine((v) => !v.supabaseUrl === !v.supabaseKey, "Set both NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, or neither.")
  .refine((v) => !v.supabaseKey?.startsWith("sb_secret_"), "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable key.");

/** Safe in the browser. Without Supabase values the app runs in guest mode. */
export const publicEnv = publicSchema.parse({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
});

export const cloudEnabled = Boolean(publicEnv.supabaseUrl && publicEnv.supabaseKey);
