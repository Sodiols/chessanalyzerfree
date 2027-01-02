import { download } from "@/lib/utils";
import { site } from "@/config/site";
import { levelOf } from "@/features/studio/engine/levels";
import { treePgn } from "@/features/studio/gameplay/pgn";
import { endingText } from "@/features/studio/gameplay/tree";
import { nameOf } from "./compare";
import { startMove, title, type Continuation } from "./record";

/** Starts at the branch, with the position in the headers, so it opens anywhere. */
export function continuationPgn(c: Continuation): string {
  const player = (side: "w" | "b") => (nameOf(c, side) === "Stockfish" ? `Stockfish, ${levelOf(c.level).name}` : nameOf(c, side));
  return treePgn(c.tree, {
    event: `${site.name} continuation`,
    white: player("w"),
    black: player("b"),
    result: c.result?.result ?? "*",
    date: c.createdAt,
    ...(c.result && { termination: endingText(c.result) }),
    comment: `Continued from move ${startMove(c)} of ${title(c)}${c.original.result === "*" ? "" : `, which ended ${c.original.result}`}.`,
  });
}
export const exportContinuation = (c: Continuation) => download(`${(c.name || title(c)).replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 70)}-from-move-${startMove(c)}.pgn`, continuationPgn(c), "application/x-chess-pgn");
