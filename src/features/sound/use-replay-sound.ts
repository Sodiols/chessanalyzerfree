import { useEffect, useRef, useState } from "react";
import type { Position } from "@/features/analysis/use-position";
import type { Game } from "@/domain/game";
import { terminalOf } from "@/domain/game";
import type { Label } from "@/domain/scoring";
import { sounds } from "./manager";
import { pieceSound, plan, praiseOnce, resultSound } from "./plan";
import { PIECE_MS } from "@/components/flight";

/** Turns what the person did into sound. It answers to actions only, never to a render, a resize or the engine. */
export function useReplaySound({ game, position, label, missed, still }: { game: Game; position: Position; label?: Label; missed: boolean; still: boolean }) {
  const { action, ply, line, last, lastMove, fen, fenBefore } = position;
  const heard = useRef(action);
  const [first] = useState(() => praiseOnce());

  useEffect(() => {
    sounds.prepare("board", "marks", "results");
    if (sounds.opening) sounds.play([{ sound: "start", at: 0 }]);
    sounds.opening = false;
    return sounds.cancel;
  }, []);

  useEffect(() => {
    if (heard.current === action) return;
    heard.current = action;
    const land = still || action.landed ? 0 : PIECE_MS;
    switch (action.kind) {
      case "none":
        return;
      case "quick":
        return sounds.cancel();
      case "start":
        return sounds.play([{ sound: "start", at: land }]);
      case "back":
        return sounds.play([{ sound: "putBack", at: land }]);
      case "replay":
        return sounds.play(plan({ piece: null, label, missed, landed: true, still }));
      case "line":
        return sounds.play(lastMove && line && line.index > 0 ? plan({ piece: pieceSound(fenBefore, lastMove), landed: !!action.landed, still }) : []);
      case "forward": {
        const fresh = first(String(ply));
        const end = ply === last ? terminalOf(fen) : null;
        const result = fresh && ply === last ? resultSound(game, { mate: end?.kind === "checkmate", stalemate: end?.kind === "draw" && end.reason === "stalemate" }) : null;
        return sounds.play(plan({ piece: lastMove ? pieceSound(fenBefore, lastMove) : null, label: fresh ? label : undefined, missed, result, landed: !!action.landed, still }));
      }
    }
  }, [action, ply, line, last, lastMove, fen, fenBefore, game, label, missed, still, first]);
}
