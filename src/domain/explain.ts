import { Chess } from "chess.js";
import { expectedOf, formatScore, type EngineLine } from "./evaluation";
import { formatLine, lineToSan, opposite, uciToMove, type GameMove, type Side } from "./game";
import { changesMate, type Assessment, type Label } from "./scoring";
import { detectHanging, detectMotifs, materialSwing } from "./tactics";

export const LABEL_TEXT: Record<Label, { name: string; symbol: string }> = {
  brilliant: { name: "Brilliant", symbol: "!!" },
  great: { name: "Great", symbol: "!" },
  book: { name: "Book", symbol: "≡" },
  best: { name: "Best", symbol: "★" },
  excellent: { name: "Excellent", symbol: "✓" },
  good: { name: "Good", symbol: "·" },
  forced: { name: "Forced", symbol: "→" },
  inaccuracy: { name: "Inaccuracy", symbol: "?!" },
  mistake: { name: "Mistake", symbol: "?" },
  blunder: { name: "Blunder", symbol: "??" },
};

export type Explanation = {
  headline: string;
  points: string[];
  /** Replayable continuations as UCI, all from the position before the move. */
  better?: { san: string; text: string; line: string[] };
  reply?: { san: string; text: string; line: string[] };
};

const name = (side: Side) => (side === "w" ? "White" : "Black");
const SHOWN = 6;

/** Every sentence comes from a legally replayed engine line or a condition checked on the board. */
export function explainMove(move: GameMove, fenBefore: string, a: Assessment): Explanation {
  const label = a.label ? LABEL_TEXT[a.label].name : null;
  const points: string[] = [];
  const bestLine = legal(fenBefore, a.best);
  const playedLine = legal(fenBefore, a.played);
  const betterExists = bestLine.length > 0 && bestLine[0] !== move.uci && (a.loss ?? 0) > 0.001;
  const bestSan = bestLine.length ? lineToSan(fenBefore, bestLine)[0] : "";

  if (a.loss === null) {
    return { headline: a.label === "forced" ? `${move.san} was the only legal move.` : `${move.san} has not been evaluated.`, points };
  }

  const headline =
    a.label === "forced"
      ? `${move.san} was the only legal move.`
      : a.label === "book"
        ? `${move.san} is a known opening move.`
        : a.missedMate && changesMate(a)
          ? `${move.san} lets a forced mate go.`
          : a.allowedMate && changesMate(a)
            ? `${move.san} allows a forced mate.`
            : a.label === "best"
              ? `${move.san} was the best move here.`
              : a.label === "great"
                ? `${move.san} was the only move that kept the position together.`
                : a.label === "brilliant"
                  ? `${move.san} gives up material for a verified return.`
                  : betterExists && a.loss > 0.05
                    ? `${label}: ${bestSan} was better than ${move.san}.`
                    : `${move.san} keeps the position about as good as it was.`;

  if (betterExists && a.best && a.loss > 0.02) {
    const { score } = a.best;
    if (score.type === "mate" && expectedOf(score, a.side) === 1) points.push(`${bestSan} forces mate in ${Math.abs(score.value)}.`);
    else {
      const motif = detectMotifs(fenBefore, bestLine[0])[0];
      const gain = materialSwing(fenBefore, quiet(fenBefore, bestLine), a.side);
      if (motif) points.push(`After ${bestSan}, ${motif.text}.`);
      if (gain >= 2) points.push(`The line after ${bestSan} wins material.`);
    }
  }
  if (a.loss > 0.05 && playedLine.length > 1) {
    const reply = playedLine[1];
    const replySan = lineToSan(fenBefore, playedLine)[1];
    const { score } = a.played!;
    if (score.type === "mate" && expectedOf(score, a.side) === 0) points.push(`${name(opposite(a.side))} answers ${replySan} and mates in ${Math.abs(score.value)}.`);
    else {
      const hanging = detectHanging(fenBefore, move.uci, reply);
      const [first] = applyMotif(fenBefore, move.uci, reply);
      if (hanging) points.push(`After ${move.san}, ${hanging.text}.`);
      else if (first) points.push(`After ${replySan}, ${first.text}.`);
      else points.push(`The strongest reply is ${replySan}.`);
    }
  }
  if (a.missedOpportunity) points.push("The previous move had been an error, so this was a chance to profit from it.");
  if (a.best && a.played && betterExists && a.loss > 0.02) points.push(`Evaluation: ${formatScore(a.best.score)} with ${bestSan}, ${formatScore(a.played.score)} after ${move.san}.`);
  if (a.confidence !== "verified" && a.loss > 0.05) points.push("This rests on one search and has not been confirmed at a greater depth.");

  return {
    headline,
    points,
    ...(betterExists && { better: { san: bestSan, text: formatLine(fenBefore, bestLine.slice(0, SHOWN)), line: bestLine.slice(0, SHOWN) } }),
    ...(playedLine.length > 1 && { reply: { san: lineToSan(fenBefore, playedLine)[1], text: formatLine(fenBefore, playedLine.slice(0, SHOWN)), line: playedLine.slice(0, SHOWN) } }),
  };
}

function legal(fen: string, line?: EngineLine): string[] {
  return line ? line.pv.slice(0, lineToSan(fen, line.pv).length) : [];
}

/** Trims a line so it does not end in the middle of a capture sequence. */
function quiet(fen: string, line: string[]): string[] {
  const sans = lineToSan(fen, line);
  let end = Math.min(8, sans.length);
  while (end > 0 && sans[end - 1].includes("x")) end--;
  return line.slice(0, end);
}

function applyMotif(fen: string, played: string, reply: string) {
  const next = replayOne(fen, played);
  return next ? detectMotifs(next, reply) : [];
}

function replayOne(fen: string, uci: string): string | null {
  const chess = new Chess(fen);
  try {
    chess.move(uciToMove(uci));
    return chess.fen();
  } catch {
    return null;
  }
}
