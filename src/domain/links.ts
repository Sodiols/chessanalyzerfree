export type GameLink =
  | { provider: "chesscom"; type: "live" | "daily"; id: string }
  | { provider: "lichess"; id: string; orientation?: "w" | "b"; ply?: number };

export type LinkResult = { ok: true; link: GameLink } | { ok: false; reason: string };

/** Lichess pages whose names are the same length as a game ID (8) or a full player ID (12). */
const LICHESS_PAGES = new Set(["training", "practice", "analysis", "insights", "streamer", "features", "timeline", "variants", "developers", "leaderboards"]);

export const looksLikeLink = (text: string) => /^\s*(https?:\/\/|www\.|(?:[a-z0-9-]+\.)*(chess\.com|lichess\.org)\b)\S*\s*$/i.test(text);

/** Extracts a validated provider and ID. The raw URL is never sent anywhere. */
export function parseGameLink(input: string): LinkResult {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, reason: "This is not a complete link." };
  }
  if (url.username || url.password || url.port) return { ok: false, reason: "Links with sign-in details or a port are not accepted." };
  const host = url.hostname.toLowerCase().replace(/^www\./, "");

  if (host === "chess.com") {
    const match = /^\/(?:(?:analysis\/)?game\/(live|daily)|(live|daily)\/game)\/(\d{1,20})\/?$/.exec(url.pathname);
    if (match) return { ok: true, link: { provider: "chesscom", type: (match[1] ?? match[2]) as "live" | "daily", id: match[3] } };
    return { ok: false, reason: "This Chess.com link does not point to a live or daily game. Look the game up by player and month, or paste its PGN." };
  }
  if (host === "lichess.org") {
    const match = /^\/(?:embed\/(?:game\/)?|game\/export\/)?([A-Za-z0-9]{8})([A-Za-z0-9]{4})?(?:\/(white|black))?\/?$/.exec(url.pathname);
    if (match && !LICHESS_PAGES.has((match[1] + (match[2] ?? "")).toLowerCase())) {
      const ply = /^#(\d{1,4})$/.exec(url.hash)?.[1];
      return {
        ok: true,
        link: {
          provider: "lichess",
          id: match[1],
          ...(match[3] && { orientation: match[3] === "black" ? "b" : "w" }),
          ...(ply && { ply: Number(ply) }),
        },
      };
    }
    return { ok: false, reason: "This Lichess link does not point to a game. Studies, puzzles and broadcasts can be added as PGN." };
  }
  return { ok: false, reason: "Only Chess.com and Lichess game links are supported. For other sites, paste or upload the PGN." };
}
