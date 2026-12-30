import { Chess, DEFAULT_POSITION } from "chess.js";
import type { Game, GameDraft, GameMove } from "./game";

export const PGN_LIMITS = { bytes: 5_000_000, games: 500, plies: 1200, variationDepth: 50 } as const;

export class PgnError extends Error {
  constructor(
    message: string,
    readonly line?: number,
    readonly ply?: number,
  ) {
    super(line ? `Line ${line}: ${message}` : message);
    this.name = "PgnError";
  }
}

type SanToken = { san: string; line: number; comment?: string; nags?: number[]; variations?: string[] };
export type RawGame = {
  headers: Record<string, string>;
  moves: SanToken[];
  result?: Game["result"];
  text: string;
  line: number;
  variations: number;
  intro?: string;
};

const RESULTS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);
const SUFFIX_NAGS: Record<string, number> = { "!": 1, "?": 2, "!!": 3, "??": 4, "!?": 5, "?!": 6 };

/** Splits PGN text into games and reads each main line. Side variations are counted, never merged into it. */
export function splitPgn(input: string): RawGame[] {
  if (input.length > PGN_LIMITS.bytes) throw new PgnError("This file is larger than 5 MB. Split it into smaller files.");
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const games: RawGame[] = [];
  let pos = 0;
  let line = 1;
  let start = 0;
  let depth = 0;
  let current: RawGame | null = null;
  let inMoves = false;
  let variationStart = 0;

  const begin = () => {
    start = pos;
    current = { headers: {}, moves: [], text: "", line, variations: 0 };
    inMoves = false;
    return current;
  };
  const finish = () => {
    if (!current) return;
    if (depth > 0) throw new PgnError("A side variation is missing its closing bracket.", line);
    current.text = text.slice(start, pos).trim();
    games.push(current);
    if (games.length > PGN_LIMITS.games) throw new PgnError(`This file has more than ${PGN_LIMITS.games} games. Split it first.`);
    current = null;
  };
  const advance = (to: number) => {
    for (; pos < to; pos++) if (text[pos] === "\n") line++;
  };

  while (pos < text.length) {
    const ch = text[pos];
    if (/\s/.test(ch)) {
      advance(pos + 1);
      continue;
    }
    if (ch === "%" && (pos === 0 || text[pos - 1] === "\n")) {
      const end = text.indexOf("\n", pos);
      advance(end < 0 ? text.length : end);
      continue;
    }
    if (ch === "[" && depth === 0) {
      if (current && inMoves) finish();
      const game: RawGame = current ?? begin();
      const header = /^\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\\n]|\\.)*)"\s*\]/.exec(text.slice(pos, pos + 5000));
      if (!header) throw new PgnError("This header tag is not written correctly.", line);
      game.headers[header[1]] = header[2].replace(/\\(.)/g, "$1");
      advance(pos + header[0].length);
      continue;
    }
    const game: RawGame = current ?? begin();
    inMoves = true;
    if (ch === "{" || ch === ";") {
      const end = text.indexOf(ch === "{" ? "}" : "\n", pos);
      if (end < 0 && ch === "{") throw new PgnError("A comment is missing its closing brace.", line);
      const stop = end < 0 ? text.length : end;
      const comment = text.slice(pos + 1, stop).replace(/\s+/g, " ").trim();
      const last = game.moves.at(-1);
      if (depth === 0 && last && comment) last.comment = last.comment ? `${last.comment} ${comment}` : comment;
      else if (depth === 0 && comment) game.intro = game.intro ? `${game.intro} ${comment}` : comment;
      advance(Math.min(stop + 1, text.length));
      continue;
    }
    if (ch === "(") {
      if (depth === 0) {
        game.variations++;
        variationStart = pos;
      }
      if (++depth > PGN_LIMITS.variationDepth) throw new PgnError("Side variations are nested too deeply.", line);
      advance(pos + 1);
      continue;
    }
    if (ch === ")") {
      if (depth === 0) throw new PgnError("There is a closing bracket without an opening one.", line);
      depth--;
      advance(pos + 1);
      const last = game.moves.at(-1);
      if (depth === 0 && last) (last.variations ??= []).push(text.slice(variationStart, pos).replace(/\s+/g, " "));
      continue;
    }
    const token = /^[^\s{}();[\]]+/.exec(text.slice(pos, pos + 200))?.[0];
    if (!token) throw new PgnError(`Unexpected character “${ch}”.`, line);
    if (depth > 0) {
      advance(pos + token.length);
      continue;
    }
    if (RESULTS.has(token)) {
      game.result = token as Game["result"];
      advance(pos + token.length);
      // A trailing comment after the result still belongs to this game.
      finish();
      continue;
    }
    const nag = /^\$(\d+)/.exec(token);
    if (nag) {
      const last = game.moves.at(-1);
      if (last) (last.nags ??= []).push(Number(nag[1]));
      advance(pos + nag[0].length);
      continue;
    }
    const number = /^\d+(?:\.+|$)|^\.+/.exec(token);
    if (number) {
      advance(pos + number[0].length);
      continue;
    }
    const suffix = /[!?]+$/.exec(token)?.[0] ?? "";
    const san = token.slice(0, token.length - suffix.length).replace(/0-0-0/, "O-O-O").replace(/0-0/, "O-O");
    if (san && san !== "e.p.") game.moves.push({ san, line });
    const glyph = SUFFIX_NAGS[suffix];
    const last = game.moves.at(-1);
    if (glyph && last) (last.nags ??= []).push(glyph);
    if (game.moves.length > PGN_LIMITS.plies) throw new PgnError(`This game is longer than ${PGN_LIMITS.plies} half-moves.`, line);
    advance(pos + token.length);
  }
  finish();
  // A stray trailing comment can open an empty record after a finished game.
  return games.filter((g) => g.moves.length > 0 || Object.keys(g.headers).length > 0);
}

export function parseClock(comment?: string): number | undefined {
  const match = /\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/.exec(comment ?? "");
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : undefined;
}

/** Comment text without machine tags such as [%clk] and [%eval]. */
export const readableComment = (comment?: string) => (comment ?? "").replace(/\[%[^\]]*\]/g, "").replace(/\s+/g, " ").trim();

const known = (value?: string) => (value && !/^[?\-.*]*$/.test(value) ? value : undefined);
const rating = (value?: string) => (value && /^\d{2,4}$/.test(value) ? Number(value) : undefined);

function playedAt(h: Record<string, string>): string | undefined {
  const date = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(h.UTCDate ?? h.Date ?? "");
  if (!date) return undefined;
  const iso = `${date[1]}-${date[2]}-${date[3]}`;
  if (Number.isNaN(Date.parse(iso))) return undefined;
  return h.UTCDate && /^\d{2}:\d{2}:\d{2}$/.test(h.UTCTime ?? "") ? `${iso}T${h.UTCTime}Z` : iso;
}

export function variantProblem(h: Record<string, string>): string | null {
  const variant = known(h.Variant)?.toLowerCase();
  if (!variant || ["standard", "chess", "from position", "normal"].includes(variant)) return null;
  return `“${h.Variant}” games are not supported yet. Only standard chess rules can be analyzed.`;
}

/** Validates one game against the rules of chess and produces the normalized record. */
export function buildGame(raw: RawGame): GameDraft {
  const h = raw.headers;
  const problem = variantProblem(h);
  if (problem) throw new PgnError(problem);
  const fen = known(h.FEN);
  if (h.SetUp === "1" && !fen) throw new PgnError("The game says it starts from a custom position, but no FEN is included.", raw.line);
  let chess: Chess;
  try {
    chess = new Chess(fen ?? DEFAULT_POSITION);
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/^Invalid FEN: /, "") : "unknown reason";
    throw new PgnError(`The starting position is not valid (${reason}).`, raw.line);
  }
  const startFen = chess.fen();
  const moves: GameMove[] = [];
  for (const token of raw.moves) {
    const moveNumber = chess.moveNumber();
    const side = chess.turn();
    const ply = moves.length + 1;
    const where = `${moveNumber}${side === "w" ? "." : "..."} ${token.san}`;
    let played;
    try {
      if (token.san === "--" || token.san === "Z0") throw new Error("null move");
      played = chess.move(token.san, { strict: false });
    } catch {
      throw new PgnError(`${where} is not a legal move here.`, token.line, ply);
    }
    const clock = parseClock(token.comment);
    moves.push({
      ply,
      side,
      moveNumber,
      san: played.san,
      uci: played.lan,
      ...(played.promotion && { promotion: played.promotion as GameMove["promotion"] }),
      ...(clock !== undefined && { clock }),
      ...(token.comment && { comment: token.comment }),
      ...(token.nags?.length && { nags: token.nags }),
      ...(token.variations?.length && { variations: token.variations }),
    });
  }
  if (!moves.length) throw new PgnError("This game has no moves to replay.", raw.line);

  const headerResult = RESULTS.has(h.Result) ? (h.Result as Game["result"]) : undefined;
  let result = raw.result && raw.result !== "*" ? raw.result : (headerResult ?? raw.result ?? "*");
  if (result === "*" && chess.isCheckmate()) result = chess.turn() === "w" ? "0-1" : "1-0";
  if (result === "*" && chess.isStalemate()) result = "1/2-1/2";
  return {
    white: { name: known(h.White) ?? "White", rating: rating(h.WhiteElo), title: known(h.WhiteTitle) },
    black: { name: known(h.Black) ?? "Black", rating: rating(h.BlackElo), title: known(h.BlackTitle) },
    result,
    termination: known(h.Termination),
    event: known(h.Event),
    ...(/^casual\b/i.test(h.Event ?? "") && { rated: false }),
    playedAt: playedAt(h),
    timeControl: known(h.TimeControl) && /\d/.test(h.TimeControl) ? h.TimeControl : undefined,
    ...(raw.intro && { intro: raw.intro }),
    pgn: raw.text,
    startFen,
    moves,
    completion: result === "*" ? "unconfirmed" : "finished",
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type Provenance = { source: "chesscom" | "lichess"; externalId: string; url: string } | { source: "pgn" };

/** Uploads are identified by players, date, result and moves, so formatting and comments do not create duplicates. */
export async function toGame(draft: GameDraft, from: Provenance): Promise<Game> {
  const importedAt = new Date().toISOString();
  if (from.source !== "pgn") return { ...draft, ...from, id: `${from.source}:${from.externalId}`, importedAt };
  const round = /\[Round\s+"([^"]*)"\]/.exec(draft.pgn)?.[1] ?? "";
  const identity = [draft.white.name, draft.black.name, draft.playedAt, draft.event, round, draft.result, draft.startFen, draft.moves.map((m) => m.uci).join(" ")];
  return { ...draft, source: "pgn", id: `pgn:${(await sha256(JSON.stringify(identity))).slice(0, 40)}`, importedAt };
}
