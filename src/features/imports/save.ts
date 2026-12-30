import type { Game, Side } from "@/domain/game";
import type { LinkedPlayer, LocalStore } from "@/features/storage/store";

/** A linked username settles which side is yours. Otherwise it stays unknown until you say so. */
export function sideOf(game: Game, players: Pick<LinkedPlayer, "provider" | "username">[]): Side | undefined {
  for (const p of players) {
    if (p.provider !== game.source) continue;
    const name = p.username.toLowerCase();
    if (game.white.name.toLowerCase() === name) return "w";
    if (game.black.name.toLowerCase() === name) return "b";
  }
  return undefined;
}

/** Importing the same game again refreshes it without losing choices made about it. */
export async function saveGame(store: LocalStore, game: Game): Promise<Game> {
  const existing = await store.get("games", game.id);
  const playerSide = existing?.playerSide ?? game.playerSide ?? sideOf(game, await store.all("players"));
  const saved: Game = {
    ...game,
    playerSide,
    importedAt: existing?.importedAt ?? game.importedAt,
    completion: existing && game.completion === "unconfirmed" ? existing.completion : game.completion,
  };
  await store.put("games", saved);
  return saved;
}
