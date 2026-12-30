import { Chess, type PieceSymbol, type Square } from "chess.js";
import { lineToSan, opposite, turnOf, uciToMove, type Side } from "./game";

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE_NAME: Record<PieceSymbol, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

export function material(fen: string, side: Side): number {
  let total = 0;
  for (const row of new Chess(fen).board()) for (const p of row) if (p && p.color === side && p.type !== "k") total += PIECE_VALUE[p.type];
  return total;
}

/** Net material the side to move can win by capturing on one square, with both sides free to stop. */
export function exchangeGain(fen: string, square: Square): number {
  const chess = new Chess(fen);
  const search = (): number => {
    const target = chess.get(square);
    if (!target) return 0;
    const capture = chess
      .moves({ verbose: true })
      .filter((m) => m.to === square && m.captured)
      .sort((a, b) => PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece])[0];
    if (!capture) return 0;
    chess.move(capture);
    const gain = PIECE_VALUE[target.type] - search();
    chess.undo();
    return Math.max(0, gain);
  };
  return search();
}

function afterMove(fen: string, uci: string) {
  const chess = new Chess(fen);
  const move = chess.move(uciToMove(uci));
  return { chess, move };
}

/** The opponent can win at least two pawns of material by taking something, and the move itself did not win that much. */
export function offersMaterial(fen: string, uci: string): boolean {
  const { chess, move } = afterMove(fen, uci);
  const won = move.captured ? PIECE_VALUE[move.captured] : 0;
  const after = chess.fen();
  const mover = move.color;
  const worst = Math.max(
    0,
    ...chess
      .board()
      .flat()
      .filter((p) => p && p.color === mover && p.type !== "k" && p.type !== "p")
      .map((p) => exchangeGain(after, p!.square)),
  );
  return worst - won >= 2;
}

/** Material balance for `side` after following a line, relative to the start of it. */
export function materialSwing(fen: string, line: string[], side: Side): number {
  const chess = new Chess(fen);
  const balance = (f: string) => material(f, side) - material(f, opposite(side));
  const before = balance(fen);
  for (const uci of line) {
    try {
      chess.move(uciToMove(uci));
    } catch {
      break;
    }
  }
  return balance(chess.fen()) - before;
}

export type Motif =
  | { kind: "checkmate"; text: string }
  | { kind: "fork"; text: string }
  | { kind: "pin"; text: string }
  | { kind: "discovered"; text: string }
  | { kind: "hanging"; text: string };

const RAYS: Record<"b" | "r", [number, number][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};
const toSquare = (f: number, r: number) => (String.fromCharCode(97 + f) + (r + 1)) as Square;

/** Names a pattern only when every condition for it holds on the board after the move. */
export function detectMotifs(fen: string, uci: string): Motif[] {
  const { chess, move } = afterMove(fen, uci);
  if (chess.isCheckmate()) return [{ kind: "checkmate", text: `${move.san} is checkmate` }];
  const found: Motif[] = [];
  const me = move.color;
  const them = opposite(me);
  const after = chess.fen();
  const moved = chess.get(move.to)!;
  const enemies = chess.board().flat().filter((p) => p && p.color === them) as { square: Square; type: PieceSymbol; color: Side }[];
  const undefended = (sq: Square) => chess.attackers(sq, them).length === 0;
  const worthTaking = (attacker: PieceSymbol, target: { square: Square; type: PieceSymbol }) =>
    target.type === "k" || PIECE_VALUE[target.type] > PIECE_VALUE[attacker] || undefended(target.square);

  // Fork: one safe piece attacks two targets that are each worth winning.
  const targets = enemies.filter((e) => chess.attackers(e.square, me).includes(move.to) && worthTaking(moved.type, e) && e.type !== "p");
  if (targets.length >= 2 && exchangeGain(after, move.to) === 0) {
    found.push({ kind: "fork", text: `the ${PIECE_NAME[moved.type]} on ${move.to} attacks the ${targets.map((t) => PIECE_NAME[t.type]).join(" and the ")} at once` });
  }

  // Absolute pin: the moved line piece, one enemy piece, then the enemy king on the same line.
  if (moved.type === "b" || moved.type === "r" || moved.type === "q") {
    const rays = moved.type === "q" ? [...RAYS.b, ...RAYS.r] : RAYS[moved.type];
    const file = move.to.charCodeAt(0) - 97;
    const rank = Number(move.to[1]) - 1;
    for (const [df, dr] of rays) {
      let front: { square: Square; type: PieceSymbol } | null = null;
      for (let f = file + df, r = rank + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
        const square = toSquare(f, r);
        const piece = chess.get(square);
        if (!piece) continue;
        if (piece.color === me) break;
        if (!front) {
          if (piece.type === "k") break;
          front = { square, type: piece.type };
          continue;
        }
        if (piece.type === "k" && front.type !== "p") {
          found.push({ kind: "pin", text: `the ${PIECE_NAME[front.type]} on ${front.square} is pinned to the king` });
        }
        break;
      }
    }
  }

  // Discovered attack: a line piece that did not move newly attacks a target through the vacated square.
  const before = new Chess(fen);
  for (const target of enemies) {
    if (target.type === "p") continue;
    const old = before.attackers(target.square, me);
    const opened = chess
      .attackers(target.square, me)
      .find((sq) => sq !== move.to && !old.includes(sq) && ["b", "r", "q"].includes(chess.get(sq)!.type) && onLine(sq, move.from, target.square));
    if (opened && worthTaking(chess.get(opened)!.type, target)) {
      found.push({ kind: "discovered", text: `moving the ${PIECE_NAME[move.piece]} opens an attack from the ${PIECE_NAME[chess.get(opened)!.type]} on the ${PIECE_NAME[target.type]} on ${target.square}` });
      break;
    }
  }
  return found;
}

function onLine(a: string, middle: string, b: string): boolean {
  const [ax, ay, mx, my, bx, by] = [a, middle, b].flatMap((s) => [s.charCodeAt(0), s.charCodeAt(1)]);
  return (mx - ax) * (by - ay) === (my - ay) * (bx - ax) && (mx - ax) * (bx - mx) >= 0 && (my - ay) * (by - my) >= 0;
}

/** After `uci`, the reply captures a piece that is lost outright. */
export function detectHanging(fen: string, uci: string, reply?: string): Motif | null {
  if (!reply) return null;
  const { chess } = afterMove(fen, uci);
  const target = chess.get(reply.slice(2, 4) as Square);
  if (!target || target.type === "p" || target.color === turnOf(chess.fen())) return null;
  // The move may itself have captured something of equal worth, which makes this a trade.
  const swing = materialSwing(fen, [uci, reply], opposite(turnOf(chess.fen())));
  if (swing > -2 || exchangeGain(chess.fen(), reply.slice(2, 4) as Square) < 2) return null;
  const san = lineToSan(chess.fen(), [reply])[0];
  return { kind: "hanging", text: `the ${PIECE_NAME[target.type]} on ${reply.slice(2, 4)} can be won with ${san}` };
}
