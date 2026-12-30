"use client";
import { Eye, Lightbulb } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Square } from "chess.js";
import { Chess } from "chess.js";
import { Board, MoveInput } from "@/components/board";
import { Button } from "@/components/ui/button";
import { lineToSan, positionsOf, type Side } from "@/domain/game";
import { PIECE_NAME } from "@/domain/tactics";
import { messageOf } from "@/lib/utils";
import type { Attempt, SolutionStep } from "./types";

export type Result = Pick<Attempt, "outcome" | "hints" | "tries">;
type Props = {
  fen: string;
  side: Side;
  solution: SolutionStep[];
  /** Checks a move that is not in the stored solution. Without it such moves are wrong. */
  judge?: (uci: string) => Promise<boolean>;
  onFinish: (result: Result) => void;
  /** Rendered only after the attempt is over. */
  reveal: (result: Result) => ReactNode;
};

const play = (fen: string, ...moves: string[]) => positionsOf(fen, moves.map((uci) => ({ uci }))).at(-1)!;

/** The board, the question, and nothing that gives the answer away. */
export function Exercise({ fen: start, side, solution, judge, onFinish, reveal }: Props) {
  const [fen, setFen] = useState(start);
  const [lastMove, setLastMove] = useState<string>();
  const [step, setStep] = useState(0);
  const [tries, setTries] = useState(0);
  const [hints, setHints] = useState(0);
  const [hint, setHint] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const answer = solution[step]?.accept[0];

  const finish = (outcome: Result["outcome"], count = tries) => {
    const value = { outcome, hints, tries: count };
    setResult(value);
    setHint("");
    onFinish(value);
  };

  const attempt = async (uci: string) => {
    if (busy || result) return;
    const san = lineToSan(fen, [uci])[0];
    const count = step === 0 || tries === 0 ? tries + 1 : tries;
    let good = solution[step].accept.includes(uci);
    if (!good && judge) {
      setBusy(true);
      setMessage(`Checking ${san}`);
      try {
        good = await judge(uci);
      } catch (e) {
        setMessage(messageOf(e));
        return;
      } finally {
        setBusy(false);
      }
    }
    if (!good) {
      setTries(tries + 1);
      setMessage(`${san} is legal, but there is something stronger. Try again.`);
      return;
    }
    setTries(count);
    setHint("");
    const reply = solution[step].replies[uci];
    const next = step + 1 < solution.length && !!reply;
    setFen(next ? play(fen, uci, reply) : play(fen, uci));
    setLastMove(next ? reply : uci);
    if (next) {
      setStep(step + 1);
      setMessage(`${san} is right. The reply is ${lineToSan(play(fen, uci), [reply])[0]}. What now?`);
      return;
    }
    setMessage(`${san} is right.`);
    finish(hints === 0 && count === 1 ? "first-try" : "with-help", count);
  };

  const giveHint = () => {
    const piece = new Chess(fen).get(answer.slice(0, 2) as Square);
    setHints(hints + 1);
    setHint(hint ? `It goes to ${answer.slice(2, 4)}.` : `Look at the ${piece ? PIECE_NAME[piece.type] : "piece"} on ${answer.slice(0, 2)}.`);
  };
  const show = () => {
    setFen(play(fen, answer));
    setLastMove(answer);
    setMessage(`The answer is ${lineToSan(fen, [answer])[0]}.`);
    finish("failed");
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)] lg:gap-10">
      <Board fen={fen} orientation={side} lastMove={lastMove} onMove={result || busy ? undefined : (uci) => void attempt(uci)} label="Exercise" />
      <div className="space-y-4">
        {!result && (
          <h2 className="text-xl">
            You are {side === "w" ? "White" : "Black"}. {step === 0 ? "Find the strongest move." : "Find the next move."}
          </h2>
        )}
        <div aria-live="polite" className="space-y-1 empty:hidden">
          {message && <p>{message}</p>}
          {hint && <p className="text-soft">{hint}</p>}
        </div>
        {!result ? (
          <>
            <MoveInput fen={fen} onMove={(uci) => void attempt(uci)} className="max-w-sm" />
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || hints >= 2} onClick={giveHint}>
                <Lightbulb aria-hidden /> {hint ? "Another hint" : "Hint"}
              </Button>
              <Button variant="quiet" disabled={busy} onClick={show}>
                <Eye aria-hidden /> Show the answer
              </Button>
            </div>
          </>
        ) : (
          reveal(result)
        )}
      </div>
    </div>
  );
}
