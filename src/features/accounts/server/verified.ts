import "server-only";
import { createHmac } from "node:crypto";
import { publicEnv } from "@/config/env";
import { serverEnv } from "@/config/server-env";

/** Writes down a name the server has confirmed itself. Only the secret key may do this. */
export async function markVerified(owner: string, provider: "lichess" | "chesscom", username: string): Promise<boolean> {
  const key = serverEnv.supabaseSecretKey!;
  const response = await fetch(`${publicEnv.supabaseUrl}/rest/v1/rpc/mark_player_verified`, {
    method: "POST",
    headers: { apikey: key, "content-type": "application/json", ...(!key.startsWith("sb_") && { authorization: `Bearer ${key}` }) },
    body: JSON.stringify({ p_owner: owner, p_username: username, ...(provider !== "lichess" && { p_provider: provider }) }),
    cache: "no-store",
  }).catch(() => null);
  return !!response?.ok;
}

/**
 * The code a person puts in their Chess.com profile. It is worked out from the account and the name, so nothing has to be
 * stored, it stays the same until they are done, and a code seen in someone's profile is worth nothing to another account.
 */
export function profileCode(owner: string, username: string): string {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const digest = createHmac("sha256", serverEnv.supabaseSecretKey!).update(`chesscom-profile:${owner}:${username.toLowerCase()}`).digest();
  return `plytrace-${[...digest.subarray(0, 10)].map((b) => letters[b % letters.length]).join("")}`;
}
