import { z } from "@/config/zod";
import { positionsOf, sideSchema, type Game, type Side } from "@/domain/game";
import { LABELS } from "@/domain/scoring";
import { endingSchema } from "@/features/studio/library/record";
import { newTree, spotAt, tipOf, treeSchema, type GameTree } from "@/features/studio/gameplay/tree";
import { challengeSchema } from "./challenges";

export const MODES = { real: "Real game", assisted: "Assisted practice", free: "Free exploration" } as const;
export type Mode = keyof typeof MODES;

/** What the person was told during the game. Kept so a result can be read for what it is. */
const helpSchema = z.object({ hints: z.number().int().min(0), revealed: z.number().int().min(0), takebacks: z.number().int().min(0), evaluation: z.boolean(), lines: z.boolean(), feedback: z.boolean() });
export type Help = z.infer<typeof helpSchema>;
export const NO_HELP: Help = { hints: 0, revealed: 0, takebacks: 0, evaluation: false, lines: false, feedback: false };
export const wasHelped = (h: Help) => h.hints + h.revealed + h.takebacks > 0 || h.evaluation || h.lines || h.feedback;

/** A copy of what a continuation needs to know about its game, so it still makes sense after that game was deleted. */
const originalSchema = z.object({
  gameId: z.string().min(1).max(200),
  white: z.string().max(200),
  black: z.string().max(200),
  result: z.enum(["1-0", "0-1", "1/2-1/2", "*"]),
  termination: z.string().max(300).optional(),
  playedAt: z.string().max(40).optional(),
  playerSide: sideSchema.optional(),
  startFen: z.string().max(120),
  moves: z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).max(1200),
});

export const continuationSchema = z.object({
  version: z.literal(1),
  id: z.string().min(1).max(80),
  name: z.string().max(120),
  original: originalSchema,
  /** Half-moves of the original before the two games part. Moves of a side line that was on the board come after it, in `tree.before`. */
  branchPly: z.number().int().min(0),
  branchFen: z.string().max(120),
  /** "retry" goes back before a move and replaces it. "here" plays on from what was on the board. */
  kind: z.enum(["here", "retry"]),
  replaced: z.object({ san: z.string().max(12), label: z.enum(LABELS).optional() }).optional(),
  mode: z.enum(["real", "assisted", "free"]),
  /** Null when one person moves both sides. */
  player: sideSchema.nullable(),
  level: z.number().int().min(1).max(7),
  /** The person has played both sides of it, so its result belongs to neither. */
  switched: z.boolean(),
  help: helpSchema,
  tree: treeSchema,
  at: z.number().int().min(0),
  end: endingSchema.nullable(),
  /** Result of the finished game, by rule or by a person. */
  result: endingSchema.nullable(),
  challenge: challengeSchema.optional(),
  /** Where the analyzer was left. */
  back: z.object({ ply: z.number().int().min(0), side: sideSchema, tab: z.string().max(20).optional(), scroll: z.number().min(0) }),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Continuation = z.infer<typeof continuationSchema>;
export type Setup = { mode: Mode; player: Side | null; level: number };
export type Back = Continuation["back"];

/** A place in a game from which it can go on. */
export type Branch = {
  kind: Continuation["kind"];
  ply: number;
  /** Every move that led here, side line included. */
  before: string[];
  fen: string;
  replaced?: Continuation["replaced"];
};

/** The position that is on the board now. */
export const branchHere = (game: Game, ply: number, history: string[]): Branch => ({ kind: "here", ply, before: history, fen: spotAt(newTree(game.startFen, history), 0).fen });

/** The position immediately before the recorded move `ply`, so that very move can be replaced. */
export function branchBefore(game: Game, ply: number, label?: NonNullable<Continuation["replaced"]>["label"]): Branch {
  const before = game.moves.slice(0, ply - 1).map((m) => m.uci);
  return { kind: "retry", ply: ply - 1, before, fen: positionsOf(game.startFen, before.map((uci) => ({ uci }))).at(-1)!, replaced: { san: game.moves[ply - 1].san, ...(label && { label }) } };
}

/** Nothing can go on after mate or a draw by rule. A resignation, a flag or an agreed draw leaves a position that can be played. */
export const canContinue = (game: Pick<Game, "startFen">, before: string[]) => !spotAt(newTree(game.startFen, before), 0).ending;

export function createContinuation(game: Game, branch: Branch, setup: Setup, back: Back, challenge?: Continuation["challenge"]): Continuation {
  const now = new Date().toISOString();
  return continuationSchema.parse({
    version: 1,
    id: crypto.randomUUID(),
    name: "",
    original: { gameId: game.id, white: game.white.name.slice(0, 200), black: game.black.name.slice(0, 200), result: game.result, termination: game.termination?.slice(0, 300), playedAt: game.playedAt, playerSide: game.playerSide, startFen: game.startFen, moves: game.moves.map((m) => m.uci) },
    branchPly: branch.ply,
    branchFen: branch.fen,
    kind: branch.kind,
    replaced: branch.replaced,
    ...setup,
    switched: false,
    help: NO_HELP,
    tree: newTree(game.startFen, branch.before),
    at: 0,
    end: null,
    result: null,
    challenge,
    back,
    createdAt: now,
    updatedAt: now,
  });
}

/** The same start again as a new record, so the first try stays. */
export function again(c: Continuation, change: Partial<Setup> = {}): Continuation {
  const now = new Date().toISOString();
  return { ...c, ...change, id: crypto.randomUUID(), name: "", switched: false, help: NO_HELP, tree: newTree(c.tree.startFen, c.tree.before), at: 0, end: null, result: null, createdAt: now, updatedAt: now };
}

/** Null for anything damaged. The row stays where it is. */
export function readContinuation(row: unknown): Continuation | null {
  const parsed = continuationSchema.safeParse(row);
  if (!parsed.success) return null;
  const c = parsed.data;
  try {
    const start = spotAt(c.tree, 0);
    if (start.fen !== c.branchFen || c.at > c.tree.nodes.length || c.branchPly > c.original.moves.length) return null;
    spotAt(c.tree, tipOf(c.tree));
    spotAt(c.tree, c.at);
    positionsOf(c.original.startFen, c.original.moves.map((uci) => ({ uci })));
    return c;
  } catch {
    return null;
  }
}

/** A continuation as one whole game from the first move, in the shape the analysis reads. */
export const fullMoves = (tree: GameTree, moves: string[]) => [...tree.before, ...moves];
export const title = (c: Pick<Continuation, "original">) => `${c.original.white} – ${c.original.black}`;
/** "move 24" for the position play began from. */
export const startMove = (c: Pick<Continuation, "branchFen">) => Number(c.branchFen.split(" ")[5]);
