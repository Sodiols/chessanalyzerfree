import { opposite, START_FEN, turnOf, type Game, type Side } from "@/domain/game";
import { tag, wrap } from "@/features/reports/snapshot";
import { childrenOf, nodeAt, originFen, type GameTree } from "./tree";

export type PgnInfo = { event: string; white: string; black: string; result: Game["result"]; /** ISO timestamp. */ date: string; termination?: string; comment?: string };

/** The game with all its variations. It starts from the custom position, so any program can set it up. */
export function treePgn(tree: GameTree, info: PgnInfo): string {
  const startFen = originFen(tree);
  const headers = [
    tag("Event", info.event),
    tag("Site", "?"),
    tag("Date", info.date.slice(0, 10).replaceAll("-", ".")),
    tag("Round", "?"),
    tag("White", info.white),
    tag("Black", info.black),
    tag("Result", info.result),
    ...(info.termination ? [tag("Termination", info.termination)] : []),
    ...(startFen === START_FEN ? [] : [tag("SetUp", "1"), tag("FEN", startFen)]),
  ];
  const parts: string[] = info.comment ? [`{${info.comment.replace(/[{}]/g, "").replace(/\s+/g, " ").trim()}}`] : [];
  /** `fresh` is set where a move of Black needs its number again: at the start and after a variation. */
  const write = (from: number, side: Side, number: number, fresh: boolean) => {
    let at = from;
    for (let children = childrenOf(tree, at); children.length; children = childrenOf(tree, at)) {
      const show = (id: number, first: boolean) => `${side === "w" ? `${number}. ` : first ? `${number}... ` : ""}${nodeAt(tree, id)!.san}`;
      const [main, ...others] = children;
      parts.push(show(main, fresh));
      const next: [Side, number] = [opposite(side), side === "b" ? number + 1 : number];
      for (const other of others) {
        const mark = parts.length;
        parts.push(show(other, true));
        write(other, ...next, false);
        parts[mark] = `(${parts[mark]}`;
        parts[parts.length - 1] += ")";
      }
      fresh = others.length > 0;
      at = main;
      [side, number] = next;
    }
  };
  write(0, turnOf(startFen), Number(startFen.split(" ")[5]), true);
  return `${headers.join("\n")}\n\n${wrap([...parts, info.result].join(" "))}\n`;
}
