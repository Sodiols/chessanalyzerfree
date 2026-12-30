import { z } from "@/config/zod";
import type { EngineLine, PositionEval } from "@/domain/evaluation";
import { positionsOf, terminalOf, type Game } from "@/domain/game";
import { buildGame, splitPgn, toGame } from "@/domain/pgn";
import type { Verification } from "@/domain/scoring";
import { assessAll, type GameAnalysis } from "@/features/analysis/analyze-game";

/**
 * Cloud form of an analysis. A position is [depth, reachedTarget, "c" | "m", value, "e2e4 e7e5 …"] or null when it was not
 * searched. Terminal positions are also null because the moves already say how the game ended.
 */
const line = z.tuple([z.number().int(), z.union([z.literal(0), z.literal(1)]), z.enum(["c", "m"]), z.number(), z.string().max(80)]);
export const compactSchema = z.object({
  profile: z.enum(["quick", "standard"]),
  engine_build: z.string(),
  eval_version: z.string(),
  status: z.enum(["complete", "partial"]),
  positions: z.array(line.nullable()).max(1201),
  key_lines: z.array(z.object({ p: z.number().int().positive(), d: z.number().int(), l: z.array(line), m: line })).max(200),
  updated_at: z.string().optional(),
});
export type CompactAnalysis = z.infer<typeof compactSchema>;
type Tuple = z.infer<typeof line>;

const PLIES = 8;
const pack = (l: EngineLine, reached = true): Tuple => [l.depth, reached ? 1 : 0, l.score.type === "mate" ? "m" : "c", l.score.value, l.pv.slice(0, PLIES).join(" ")];
const unpack = (t: Tuple, rank: number): EngineLine => ({ rank, depth: t[0], score: { type: t[2] === "m" ? "mate" : "cp", value: t[3] }, pv: t[4].split(" ").filter(Boolean) });

export function compact(a: GameAnalysis): CompactAnalysis {
  return {
    profile: a.profile,
    engine_build: a.engineBuild,
    eval_version: a.evalVersion,
    status: a.status,
    positions: a.evals.map((e) => (e?.lines[0] ? pack(e.lines[0], e.reachedTarget) : null)),
    key_lines: a.verifications.map((v) => ({ p: v.ply, d: v.depth, l: v.lines.map((l) => pack(l)), m: pack(v.played) })),
  };
}

/** Rebuilds labels from the stored scores, using the rules the analysis was made with. */
export function expand(game: Game, c: CompactAnalysis, inBook: (fen: string) => boolean): GameAnalysis {
  const fens = positionsOf(game.startFen, game.moves);
  const evals = fens.map((fen, ply): PositionEval | undefined => {
    const terminal = terminalOf(fen);
    if (terminal) return { ply, depth: 0, reachedTarget: true, lines: [], terminal };
    const t = c.positions[ply];
    return t ? { ply, depth: t[0], reachedTarget: t[1] === 1, lines: [unpack(t, 1)] } : undefined;
  });
  const verifications: Verification[] = c.key_lines.filter((k) => k.p <= game.moves.length).map((k) => ({ ply: k.p, depth: k.d, lines: k.l.map((t, i) => unpack(t, i + 1)), played: unpack(k.m, 1) }));
  return {
    gameId: game.id,
    profile: c.profile,
    engineBuild: c.engine_build,
    evalVersion: c.eval_version,
    status: c.status,
    evals,
    verifications,
    assessments: assessAll(game, fens, evals, verifications, inBook),
    updatedAt: c.updated_at ?? new Date().toISOString(),
  };
}

export const cloudGameSchema = z.object({
  id: z.uuid(),
  local_id: z.string(),
  source: z.enum(["chesscom", "lichess", "pgn"]),
  external_id: z.string().nullable(),
  url: z.string().nullable(),
  player_side: z.enum(["w", "b"]).nullable(),
  completion: z.enum(["finished", "study"]),
  played_at: z.string().nullable(),
  rated: z.boolean().nullable(),
  pgn: z.string(),
  updated_at: z.string(),
});
export type CloudGame = z.infer<typeof cloudGameSchema>;

export function packGame(g: Game) {
  return {
    local_id: g.id,
    source: g.source,
    external_id: g.externalId ?? null,
    url: g.url ?? null,
    white: g.white.name.slice(0, 200),
    black: g.black.name.slice(0, 200),
    result: g.result,
    played_at: g.playedAt ?? null,
    rated: g.rated ?? null,
    player_side: g.playerSide ?? null,
    completion: g.completion === "study" ? "study" : "finished",
    pgn: g.pgn,
  };
}

/** The PGN is the source of truth, so a stored game is replayed and validated again when it comes back. */
export async function unpackGame(c: CloudGame): Promise<Game> {
  const draft = buildGame(splitPgn(c.pgn)[0]);
  const game = await toGame({ ...draft, playedAt: draft.playedAt ?? c.played_at ?? undefined, completion: c.completion, rated: c.rated ?? draft.rated }, c.source === "pgn" ? { source: "pgn" } : { source: c.source, externalId: c.external_id ?? "", url: c.url ?? "" });
  return { ...game, id: c.local_id, url: c.url ?? undefined, playerSide: c.player_side ?? undefined };
}
