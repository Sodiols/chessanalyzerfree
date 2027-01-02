import { Chess } from "chess.js";
import { START_FEN, turnOf, uciToMove, type Side } from "@/domain/game";
import { mateFor } from "@/domain/evaluation";
import type { ChessEngine } from "@/features/analysis/engine/types";
import { draftOf, EMPTY, type Draft, type Piece } from "../editor/draft";
import { checkPosition } from "../validation/check";

export const CATEGORIES = {
  legal: "Random legal position",
  opening: "Opening position",
  middlegame: "Middlegame position",
  endgame: "Endgame position",
  pawns: "King and pawn endgame",
  rooks: "Rook endgame",
  queens: "Queen endgame",
  minor: "Knight and bishop endgame",
  mate: "Checkmate practice",
} as const;
export type Category = keyof typeof CATEGORIES;
/** Only these start the engine. */
export const USES_ENGINE: Category[] = ["middlegame", "mate"];

export type Puzzle = { side: Side; moves: number; line: string[] };
export type Generated = { draft: Draft; /** Where it comes from, in words. */ source: string; puzzle?: Puzzle };
type Tools = {
  random?: () => number;
  /** Positions of the opening catalogue. */
  inBook: (fen: string) => boolean;
  /** Asked for only when the category needs it. */
  engine: () => Promise<ChessEngine>;
  signal?: AbortSignal;
};

const pick = <T>(items: readonly T[], random: () => number) => items[Math.floor(random() * items.length)];
const between = (low: number, high: number, random: () => number) => low + Math.floor(random() * (high - low + 1));

/** Legal moves from the start that never leave the opening catalogue, so the counters and castling rights are the real ones. */
function openingWalk(plies: number, inBook: Tools["inBook"], random: () => number): Chess {
  const chess = new Chess(START_FEN);
  for (let i = 0; i < plies; i++) {
    const known = chess.moves().filter((san) => {
      // The catalogue has Fool’s Mate in it.
      if (san.endsWith("#")) return false;
      chess.move(san);
      const hit = inBook(chess.fen());
      chess.undo();
      return hit;
    });
    if (!known.length) break;
    chess.move(pick(known, random));
  }
  return chess;
}

function legalWalk(random: () => number): Chess {
  const chess = new Chess(START_FEN);
  const plies = between(12, 70, random);
  for (let i = 0; i < plies; i++) {
    const moves = chess.moves();
    chess.move(pick(moves, random));
    if (!chess.isGameOver()) continue;
    // One step back from the end, so there is something left to play.
    chess.undo();
    break;
  }
  return chess;
}

/** White and Black pieces besides the kings, in FEN letters. */
const MATERIAL: Record<Exclude<Category, "legal" | "opening" | "middlegame">, [string, string][]> = {
  pawns: [["P", ""], ["PP", "P"], ["PP", "PP"], ["PPP", "PP"], ["PPP", "PPP"], ["PPPP", "PPP"]],
  rooks: [["RP", "R"], ["RPP", "RP"], ["RPPP", "RPP"], ["RPPP", "RPPP"], ["R", "PP"], ["RPPPP", "RPPP"]],
  queens: [["QP", "Q"], ["QPP", "QP"], ["QPPP", "QPP"], ["Q", "P"], ["QPPP", "QPPP"]],
  minor: [["NB", ""], ["NP", "B"], ["BP", "N"], ["NPP", "BP"], ["BPP", "NP"], ["NPPP", "BPPP"], ["BPPP", "NPPP"], ["NBPP", "BNPP"]],
  endgame: [["RPPP", "RPPP"], ["RBPP", "RNPP"], ["BPPP", "NPPP"], ["PPP", "PPP"], ["QPP", "QPP"], ["RNPP", "RBPP"], ["RP", "BPP"], ["RRPP", "RRPP"]],
  mate: [["QR", "PP"], ["RR", "PPP"], ["QN", "RPP"], ["QB", "RPP"], ["RRN", "RPP"], ["QRP", "QPP"], ["QNP", "RBPP"], ["RBN", "PP"]],
};

/** Puts a known set of pieces on random squares until the same check as in the editor accepts it and the game is still open. */
function construct(category: keyof typeof MATERIAL, random: () => number): string {
  for (;;) {
    const sides = pick(MATERIAL[category], random);
    const [white, black] = random() < 0.5 ? sides : [sides[1], sides[0]];
    const pieces: Draft["pieces"] = {};
    const put = (piece: Piece) => {
      for (;;) {
        const square = pick([..."abcdefgh"], random) + (piece[1] === "P" ? between(2, 7, random) : between(1, 8, random));
        if (!pieces[square]) return void (pieces[square] = piece);
      }
    };
    for (const [side, set] of [["w", white], ["b", black]] as const) for (const type of `K${set}`) put((side + type) as Piece);
    const strong: Side = (white.length > black.length) === (category === "mate" || random() < 0.5) ? "w" : "b";
    const check = checkPosition({ ...EMPTY, pieces, turn: strong });
    if (check.status === "playable" && !check.inCheck) return check.fen;
  }
}

/** Sensible moves after an opening: the engine plays both sides quickly and not too well. */
async function middlegame({ inBook, engine, signal }: Tools, random: () => number): Promise<string> {
  const player = await engine();
  for (;;) {
    const chess = openingWalk(10, inBook, random);
    const moves = chess.history({ verbose: true }).map((m) => m.lan as string);
    const more = between(14, 22, random);
    for (let i = 0; i < more && !chess.isGameOver(); i++) {
      const { lines } = await player.analyzePosition({ startFen: START_FEN, moves, depth: 6, moveTimeMs: 500, multiPv: 3, signal });
      // One of the best three, as long as it does not throw the game away.
      const value = (n: number) => (lines[n]?.score.type === "cp" ? lines[n].score.value : Infinity);
      const sound = lines.filter((_, n) => n === 0 || Math.abs(value(n) - value(0)) < 60);
      const uci = pick(sound, random).pv[0];
      chess.move(uciToMove(uci));
      moves.push(uci);
    }
    const queens = chess.fen().split(" ")[0].replace(/[^qQ]/g, "").length;
    if (!chess.isGameOver() && !chess.isCheck() && queens) return chess.fen();
  }
}

const MATE_TRIES = 150;
/** A forced mate in two to four, found and then confirmed by the engine, with one clearly best first move. */
async function matePuzzle({ engine, signal }: Tools, random: () => number): Promise<{ fen: string; puzzle: Puzzle }> {
  const solver = await engine();
  for (let i = 0; i < MATE_TRIES; i++) {
    const fen = construct("mate", random);
    const side = turnOf(fen);
    const search = (depth: number) => solver.analyzePosition({ startFen: fen, moves: [], depth, moveTimeMs: 1500, multiPv: 2, signal });
    const first = (await search(9)).lines;
    const score = first[0]?.score;
    if (score?.type !== "mate" || !mateFor(score, side) || Math.abs(score.value) < 2 || Math.abs(score.value) > 4) continue;
    const { lines } = await search(16);
    const [best, second] = lines;
    if (!best || !mateFor(best.score, side) || best.score.value !== score.value) continue;
    if (second && mateFor(second.score, side) && Math.abs(second.score.value) <= Math.abs(best.score.value)) continue;
    // The line has to end in checkmate on a real board, not only in the score.
    const chess = new Chess(fen);
    const line = best.pv.slice(0, Math.abs(best.score.value) * 2 - 1);
    try {
      for (const uci of line) chess.move(uciToMove(uci));
    } catch {
      continue;
    }
    if (chess.isCheckmate()) return { fen, puzzle: { side, moves: Math.abs(best.score.value), line } };
  }
  throw new Error("No clean checkmate was found this time. Try again.");
}

/** Every result is playable and has passed the same check as a position made by hand. */
export async function generate(category: Category, tools: Tools): Promise<Generated> {
  const random = tools.random ?? Math.random;
  const from = (fen: string, source: string, puzzle?: Puzzle): Generated => {
    const draft = draftOf(fen);
    if (checkPosition(draft).status !== "playable") throw new Error("The generated position did not pass the check. Try again.");
    return { draft, source, ...(puzzle && { puzzle }) };
  };
  switch (category) {
    case "legal":
      return from(legalWalk(random).fen(), "Reached by random legal moves from the starting position.");
    case "opening":
      return from(openingWalk(between(6, 14, random), tools.inBook, random).fen(), "From the opening catalogue, move by move.");
    case "middlegame":
      return from(await middlegame(tools, random), "An opening from the catalogue, played on by the engine.");
    case "mate": {
      const { fen, puzzle } = await matePuzzle(tools, random);
      return from(fen, `${puzzle.side === "w" ? "White" : "Black"} mates in ${puzzle.moves}. Checked with Stockfish.`, puzzle);
    }
    default:
      return from(construct(category, random), "Set up at random and checked for legality. Who is better is for you to find out.");
  }
}
