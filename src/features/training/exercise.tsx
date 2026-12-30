"use client";
import { Eye, Lightbulb } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Square } from "chess.js";
import { Chess } from "chess.js";
import { Board, MoveInput } from "@/components/board";
import { Button } from "@/components/ui/button";
import { lineToSan, positionsOf, type Side } from "@/domain/game";
import { PIECE_NAME } from "@/domain/tactics";
import { sounds, type SoundId } from "@/features/sound/manager";
import { MuteButton } from "@/features/sound/mute-button";
import { landing, pieceSound } from "@/features/sound/plan";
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
  /** Heard when the last move is found. */
  success?: SoundId;
};

const play = (fen: string, ...moves: string[]) => positionsOf(fen, moves.map((uci) => ({ uci }))).at(-1)!;

/** The board, the question, and nothing that gives the answer away. */
export function Exercise({ fen: start, side, solution, judge, onFinish, reveal, success = "solved" }: Props) {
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
  useEffect(() => {
    sounds.prepare("board", "training");
    return sounds.cancel;
  }, []);
  /** Only after a move has been judged. Until then a right and a wrong move sound the same: silent. */
  const hear = (uci: string, dropped: boolean, then?: SoundId) => {
    const land = landing(dropped);
    const piece = pieceSound(fen, uci);
    sounds.play([...(piece ? [{ sound: piece, at: land }] : []), ...(then ? [{ sound: then, at: land + (piece === "mate" ? 1150 : 260) }] : [])]);
  };

  const finish = (outcome: Result["outcome"], count = tries) => {
    const value = { outcome, hints, tries: count };
    setResult(value);
    setHint("");
    onFinish(value);
  };

  const attempt = async (uci: string, dropped = false) => {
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
      sounds.play([{ sound: "incorrect", at: 0 }]);
      return;
    }
    setTries(count);
    setHint("");
    const reply = solution[step].replies[uci];
    const next = step + 1 < solution.length && !!reply;
    hear(uci, dropped, next ? "correct" : success);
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
    sounds.play([{ sound: "hint", at: 0 }]);
    setHints(hints + 1);
    setHint(hint ? `It goes to ${answer.slice(2, 4)}.` : `Look at the ${piece ? PIECE_NAME[piece.type] : "piece"} on ${answer.slice(0, 2)}.`);
  };
  const show = () => {
    hear(answer, false);
    setFen(play(fen, answer));
    setLastMove(answer);
    setMessage(`The answer is ${lineToSan(fen, [answer])[0]}.`);
    finish("failed");
  };

  return (
    <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] lg:grid-cols-[minmax(0,min(38rem,100dvh-12rem))_minmax(0,1fr)] lg:gap-10">
      <Board fen={fen} orientation={side} lastMove={lastMove} onMove={result || busy ? undefined : (uci, dropped) => void attempt(uci, dropped)} label="Exercise" />
      <div className="space-y-4">
        {!result && (
          <h2 className="text-lg">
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
              <MuteButton className="ml-auto w-10 px-0 md:ml-0" />
            </div>
          </>
        ) : (
          reveal(result)
        )}
      </div>
    </div>
  );
}
