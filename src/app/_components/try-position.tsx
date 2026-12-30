"use client";
import { useState } from "react";
import { Board, MoveInput } from "@/components/board";
import { Button } from "@/components/ui/button";
import { START_FEN, lineToSan, positionsOf } from "@/domain/game";

const START = ["f2f3", "e7e5", "g2g4"];
const FEN = positionsOf(START_FEN, START.map((uci) => ({ uci })))[3];
const ANSWER = "d8h4";

/** The product in one exercise: a decision from a game, with the answer held back. */
export function TryPosition() {
  const [played, setPlayed] = useState<string | null>(null);
  const solved = played === ANSWER;
  const fen = played ? positionsOf(FEN, [{ uci: played }])[1] : FEN;
  return (
    <section aria-label="Try a position">
      <Board fen={fen} orientation="b" lastMove={played ?? START[2]} onMove={played ? undefined : setPlayed} label="Practice position" />
      <div className="mt-3 min-h-24" aria-live="polite">
        {!played && (
          <>
            <p className="mb-2">White has just played g4. You are Black. What is the strongest move?</p>
            <MoveInput fen={FEN} onMove={setPlayed} />
          </>
        )}
        {played && (
          <>
            <p>{solved ? "Qh4 is checkmate. Your own games become exercises like this one." : `${lineToSan(FEN, [played])[0]} misses a win on the spot. Look at the squares around White’s king.`}</p>
            <Button size="sm" className="mt-2" onClick={() => setPlayed(null)}>
              {solved ? "Set it up again" : "Try again"}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
