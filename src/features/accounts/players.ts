import type { SupabaseClient } from "@supabase/supabase-js";
import type { Game } from "@/domain/game";
import { fromProvider, importApi } from "@/features/imports/client";
import type { ProviderGame } from "@/features/imports/contract";
import { saveGame, sideOf } from "@/features/imports/save";
import type { LinkedPlayer, LocalStore } from "@/features/storage/store";

export const playerId = (provider: LinkedPlayer["provider"], username: string) => `${provider}:${username.toLowerCase()}`;

export async function linkPlayer(store: LocalStore, provider: LinkedPlayer["provider"], username: string, verified = false): Promise<LinkedPlayer> {
  const id = playerId(provider, username);
  const existing = await store.get("players", id);
  const player: LinkedPlayer = { id, provider, username, verified: verified || (existing?.verified ?? false), addedAt: existing?.addedAt ?? new Date().toISOString(), lastSync: existing?.lastSync };
  await store.put("players", player);
  // Games already imported can now be recognized as yours. A side you chose yourself is left alone.
  for (const game of await store.all("games")) {
    const side = game.playerSide ? undefined : sideOf(game, [player]);
    if (side) await store.put("games", { ...game, playerSide: side });
  }
  return player;
}

const LIMIT = 40;

/** One bounded, manual update: the newest finished games since the last one, never a whole history. */
export async function syncPlayer(store: LocalStore, player: LinkedPlayer, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<{ added: number; skipped: number }> {
  const since = player.lastSync ? Date.parse(player.lastSync) : 0;
  const startedAt = new Date().toISOString();
  let games: ProviderGame[];
  if (player.provider === "lichess") {
    games = (await importApi.lichessGames(player.username, since ? { since } : {}, signal)).games;
  } else {
    const [latest] = await importApi.chessComMonths(player.username.toLowerCase(), signal);
    games = latest ? (await importApi.chessComGames(player.username.toLowerCase(), latest, 1, signal)).games : [];
    // Chess.com publishes with a delay, so games up to a day before the last update are checked again.
    if (since) games = games.filter((g) => !g.playedAt || Date.parse(g.playedAt) > since - 86_400_000);
  }
  games = games.slice(0, LIMIT);
  const known = new Set((await store.all("games")).map((g) => g.id));
  let added = 0;
  let skipped = 0;
  for (const [i, g] of games.entries()) {
    if (signal?.aborted) break;
    if (!known.has(`${g.provider}:${g.externalId}`)) {
      let game: Game | null = null;
      try {
        game = await fromProvider(g);
      } catch {
        // Variants and unreadable games are counted, not hidden.
        skipped++;
      }
      if (game) {
        await saveGame(store, game);
        added++;
      }
    }
    onProgress(i + 1, games.length);
  }
  if (!signal?.aborted) await store.put("players", { ...player, lastSync: startedAt });
  return { added, skipped };
}

/** Merges linked usernames between this device and the account. Verification only ever comes from the server. */
export async function mergePlayers(client: SupabaseClient, store: LocalStore): Promise<void> {
  const { data, error } = await client.from("players").select("provider, username, verified_at");
  if (error) return;
  const remote = new Map(data.map((r) => [playerId(r.provider, r.username), r]));
  for (const r of remote.values()) await linkPlayer(store, r.provider, r.username, !!r.verified_at);
  for (const p of await store.all("players")) if (!remote.has(p.id)) await client.from("players").insert({ provider: p.provider, username: p.username });
}

export async function unlinkPlayer(store: LocalStore, player: LinkedPlayer, client: SupabaseClient | null): Promise<void> {
  if (client) await client.from("players").delete().eq("provider", player.provider).ilike("username", player.username.replace(/_/g, "\\_"));
  await store.remove("players", player.id);
}
