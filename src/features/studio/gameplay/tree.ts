import { Chess } from "chess.js";
import { z } from "@/config/zod";
import { opposite, positionKey, turnOf, uciToMove, type Game, type GameMove, type Side } from "@/domain/game";
import { AUTOMATIC_DRAW } from "../validation/check";

const uciSchema = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
const nodeSchema = z.object({ uci: uciSchema, san: z.string().max(12), parent: z.number().int().min(0), children: z.array(z.number().int().positive()) });
type TreeNode = z.infer<typeof nodeSchema>;

/**
 * Every move played from one starting position, with all its variations. Node 0 is the start and carries no move. The first child of
 * a node is the main line. `before` holds the moves that led to the start when they are known, because repetition counts them.
 */
export const treeSchema = z
  .object({ startFen: z.string().max(120), before: z.array(uciSchema).max(1200), children: z.array(z.number().int().positive()), nodes: z.array(nodeSchema).max(5000) })
  .refine((t) => t.nodes.every((n, i) => n.parent <= i && n.children.every((c) => t.nodes[c - 1]?.parent === i + 1)) && t.children.every((c) => t.nodes[c - 1]?.parent === 0), "The moves do not fit together.");
export type GameTree = z.infer<typeof treeSchema>;

export const newTree = (startFen: string, before: string[] = []): GameTree => ({ startFen, before, children: [], nodes: [] });
const node = (tree: GameTree, id: number): TreeNode | undefined => tree.nodes[id - 1];
export const nodeAt = node;
export const childrenOf = (tree: GameTree, id: number): number[] => (id ? (node(tree, id)?.children ?? []) : tree.children);
export const parentOf = (tree: GameTree, id: number): number => node(tree, id)?.parent ?? 0;

/** Node IDs from the first move down to `id`. Empty for the start. */
export function pathTo(tree: GameTree, id: number): number[] {
  const path: number[] = [];
  for (let at = id; at > 0; at = parentOf(tree, at)) path.unshift(at);
  return path;
}
/** The end of the main continuation from `id`. */
export function tipOf(tree: GameTree, id = 0): number {
  let at = id;
  for (let next = childrenOf(tree, at)[0]; next; next = childrenOf(tree, at)[0]) at = next;
  return at;
}
export const movesTo = (tree: GameTree, id: number): string[] => pathTo(tree, id).map((n) => node(tree, n)!.uci);

/** Where play began, with everything known before it. */
function replay(tree: GameTree, id: number): Chess {
  const chess = new Chess(tree.startFen);
  for (const uci of [...tree.before, ...movesTo(tree, id)]) chess.move(uciToMove(uci));
  return chess;
}
/** The position play began from: after the earlier moves, or the starting FEN itself. */
export const originFen = (tree: GameTree) => (tree.before.length ? replay(tree, 0).fen() : tree.startFen);

/** Adds a legal move below `at`, or finds it there. Null when the rules forbid it. `main` puts it in front of its siblings. */
export function addMove(tree: GameTree, at: number, uci: string, main = false): { tree: GameTree; id: number } | null {
  const known = childrenOf(tree, at).find((c) => node(tree, c)!.uci === uci);
  if (known) return { tree: main ? promote(tree, known) : tree, id: known };
  let san: string;
  try {
    san = replay(tree, at).move(uciToMove(uci)).san;
  } catch {
    return null;
  }
  const id = tree.nodes.length + 1;
  const nodes = [...tree.nodes, { uci, san, parent: at, children: [] }];
  const add = (children: number[]) => (main ? [id, ...children] : [...children, id]);
  if (!at) return { tree: { ...tree, children: add(tree.children), nodes }, id };
  nodes[at - 1] = { ...nodes[at - 1], children: add(nodes[at - 1].children) };
  return { tree: { ...tree, nodes }, id };
}

/** Makes the move the main one of its position. */
export function promote(tree: GameTree, id: number): GameTree {
  const parent = parentOf(tree, id);
  const front = [id, ...childrenOf(tree, parent).filter((c) => c !== id)];
  if (!parent) return { ...tree, children: front };
  return { ...tree, nodes: tree.nodes.map((n, i) => (i === parent - 1 ? { ...n, children: front } : n)) };
}
/** The whole line becomes the main one, up to the start. */
export const promoteLine = (tree: GameTree, id: number) => pathTo(tree, id).reduce(promote, tree);

/** Takes the move off with everything after it. Its number stays reserved, so the other moves keep theirs. */
export function cut(tree: GameTree, id: number): GameTree {
  const parent = parentOf(tree, id);
  const left = childrenOf(tree, parent).filter((c) => c !== id);
  return parent ? { ...tree, nodes: tree.nodes.map((n, i) => (i === parent - 1 ? { ...n, children: left } : n)) } : { ...tree, children: left };
}

export type DrawReason = "stalemate" | "insufficient" | "fivefold" | "seventy-five";
export type Ending = { result: Exclude<Game["result"], "*">; by: "checkmate" | DrawReason | "resignation" | "threefold" | "fifty" | "agreement" };
export type Spot = {
  fen: string;
  /** The position the last move was played from. */
  fenBefore: string;
  lastMove?: string;
  turn: Side;
  inCheck: boolean;
  /** The game is over here by rule. */
  ending: Ending | null;
  /** A draw the side to move may ask for. */
  claim: "threefold" | "fifty" | null;
};

/** Everything the rules say about one position, with the full history behind it. */
export function spotAt(tree: GameTree, id: number): Spot {
  const chess = new Chess(tree.startFen);
  const seen = new Map<string, number>();
  const note = () => seen.set(positionKey(chess.fen()), (seen.get(positionKey(chess.fen())) ?? 0) + 1);
  note();
  let fenBefore = chess.fen();
  const moves = [...tree.before, ...movesTo(tree, id)];
  for (const uci of moves) {
    fenBefore = chess.fen();
    chess.move(uciToMove(uci));
    note();
  }
  const fen = chess.fen();
  const turn = chess.turn();
  const times = seen.get(positionKey(fen)) ?? 1;
  const quiet = Number(fen.split(" ")[4]);
  const draw = (by: DrawReason): Ending => ({ result: "1/2-1/2", by });
  const ending: Ending | null = chess.isCheckmate()
    ? { result: turn === "w" ? "0-1" : "1-0", by: "checkmate" }
    : chess.isStalemate()
      ? draw("stalemate")
      : chess.isInsufficientMaterial()
        ? draw("insufficient")
        : times >= 5
          ? draw("fivefold")
          : quiet >= AUTOMATIC_DRAW
            ? draw("seventy-five")
            : null;
  return { fen, fenBefore, lastMove: id || tree.before.length ? moves.at(-1) : undefined, turn, inCheck: chess.isCheck(), ending, claim: ending ? null : times >= 3 ? "threefold" : quiet >= 100 ? "fifty" : null };
}

const ENDED: Record<Ending["by"], string> = {
  checkmate: "checkmate",
  stalemate: "stalemate",
  insufficient: "insufficient material",
  fivefold: "fivefold repetition",
  "seventy-five": "the seventy-five move rule",
  threefold: "threefold repetition",
  fifty: "the fifty move rule",
  agreement: "agreement",
  resignation: "resignation",
};
export const endingText = ({ result, by }: Ending) => (result === "1/2-1/2" ? `Draw by ${ENDED[by]}` : `${result === "1-0" ? "White" : "Black"} wins by ${ENDED[by]}`);
export const resigned = (side: Side): Ending => ({ result: side === "w" ? "0-1" : "1-0", by: "resignation" });

/**
 * One line of the tree in the shape the analysis and the reports read. It is never stored with imported games. Plies count from the
 * position play began from.
 */
export const lineGame = (tree: GameTree, tip: number): Game => gameFrom(originFen(tree), pathTo(tree, tip).map((id) => node(tree, id)!));

/** The same line with the moves before it. The engine then sees every repetition, and finds what was searched for the original game. */
export function wholeGame(tree: GameTree, tip: number): Game {
  const chess = new Chess(tree.startFen);
  const before = tree.before.map((uci) => ({ uci, san: chess.move(uciToMove(uci)).san }));
  return gameFrom(tree.startFen, [...before, ...pathTo(tree, tip).map((id) => node(tree, id)!)]);
}

/** A game record around a list of moves. */
export function gameFrom(startFen: string, line: { uci: string; san: string }[]): Game {
  let side = turnOf(startFen);
  let number = Number(startFen.split(" ")[5]);
  const moves = line.map(({ uci, san }, i): GameMove => {
    const move: GameMove = { ply: i + 1, side, moveNumber: number, san, uci, ...(uci[4] && { promotion: uci[4] as GameMove["promotion"] }) };
    if (side === "b") number++;
    side = opposite(side);
    return move;
  });
  return { id: "practice", source: "pgn", white: { name: "White" }, black: { name: "Black" }, result: "*", pgn: "", startFen, moves, completion: "study", importedAt: "" };
}
