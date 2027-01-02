"use client";
import { ChevronsUp, Scissors } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { shortPosition } from "@/domain/evaluation";
import { LABEL_TEXT } from "@/domain/explain";
import { turnOf } from "@/domain/game";
import { MoveMark } from "@/features/analysis/labels";
import { cn } from "@/lib/utils";
import type { Mark } from "../engine/use-feedback";
import { childrenOf, nodeAt, originFen, pathTo, tipOf, type GameTree } from "../gameplay/tree";
import type { Play } from "../gameplay/use-play";

type Props = { play: Play; markOf: (id: number) => Mark | undefined; /** Against the computer there is one line and nothing to rearrange. */ fixed?: boolean; empty: string; className?: string };
const LOUD = ["brilliant", "great", "inaccuracy", "mistake", "blunder"];

/** A score sheet like the one in the analyzer. Other tries stand below the move they replace. */
export function TreeMoves({ play, markOf, fixed, empty, className }: Props) {
  const { tree, at, dispatch } = play;
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    // Scrolls the list only, never the page. Again when the list itself gets more or less room.
    const show = () => {
      const row = box.querySelector<HTMLElement>("[aria-current]");
      const offset = row ? row.getBoundingClientRect().top - box.getBoundingClientRect().top : 0;
      if (!row) box.scrollTop = 0;
      else if (offset < 0 || offset > box.clientHeight - 48) box.scrollTop += offset - box.clientHeight / 2;
    };
    const watcher = new ResizeObserver(show);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [at, tree]);
  const start = useMemo(() => {
    const fen = originFen(tree);
    return { black: turnOf(fen) === "b" ? 1 : 0, number: Number(fen.split(" ")[5]) };
  }, [tree]);
  /** Move number and side of the move at this depth, counted from 1. */
  const place = (depth: number) => ({ white: (depth - 1 + start.black) % 2 === 0, number: start.number + Math.floor((depth - 1 + start.black) / 2) });

  const rows = useMemo(() => {
    const out: { depth: number; w?: number; b?: number; others: number[] }[] = [];
    let depth = 0;
    for (let parent = 0, next = childrenOf(tree, 0); next.length; parent = next[0], next = childrenOf(tree, parent)) {
      depth++;
      const white = (depth - 1 + start.black) % 2 === 0;
      const row = out.at(-1);
      if (white || !row || row.others.length) out.push({ depth, [white ? "w" : "b"]: next[0], others: next.slice(1) });
      else {
        row.b = next[0];
        row.others = next.slice(1);
      }
    }
    return out;
  }, [tree, start]);
  const main = new Set(pathTo(tree, tipOf(tree)));

  const cell = (id: number | undefined) => {
    if (!id) return <span className="self-center px-2 text-soft">…</span>;
    const mark = markOf(id);
    const label = mark?.assessment.label;
    const active = id === at;
    return (
      <button type="button" aria-current={active ? "step" : undefined} onClick={() => dispatch({ type: "go", id })} className={cn("flex h-11 min-w-0 items-center gap-1.5 px-2 text-left hover:bg-raised lg:h-9", active && "bg-ink text-canvas hover:bg-ink")}>
        <span className="font-medium">{nodeAt(tree, id)!.san}</span>
        {label && (active || LOUD.includes(label)) && <MoveMark label={label} className="size-4.5" />}
        {label && <span className="sr-only">{LABEL_TEXT[label].name}</span>}
        {mark?.value && <span className={cn("ml-auto text-xs", !active && "text-soft")}>{shortPosition(mark.value)}</span>}
      </button>
    );
  };

  if (!tree.children.length) return <p className={cn("p-3 text-soft", className)}>{empty}</p>;
  return (
    <>
      <ol ref={list} aria-label="Moves" tabIndex={0} className={cn("figures min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]", className)}>
        {rows.map((row) => (
          <li key={row.depth} className="border-b border-line/60">
            <div className="grid grid-cols-[2.75rem_1fr_1fr] items-stretch">
              <span className="self-center pl-2 text-sm text-soft">{place(row.depth).number}</span>
              {cell(row.w)}
              {row.b && cell(row.b)}
            </div>
            {row.others.map((id) => (
              <p key={id} className="border-l-2 border-line-strong/60 py-1 pr-2 pl-2 text-sm leading-7 max-lg:leading-9">
                <Line tree={tree} id={id} at={at} place={place} markOf={markOf} onSelect={(to) => dispatch({ type: "go", id: to })} />
              </p>
            ))}
          </li>
        ))}
      </ol>
      {!fixed && at > 0 && (
        <div className="flex flex-wrap gap-1 border-t border-line p-1.5">
          {!main.has(at) && (
            <Button size="sm" variant="quiet" onClick={() => dispatch({ type: "promote", id: at })}>
              <ChevronsUp aria-hidden /> Make this the main line
            </Button>
          )}
          <Button size="sm" variant="quiet" onClick={() => dispatch({ type: "cut", id: at })}>
            <Scissors aria-hidden /> Remove from here
          </Button>
        </div>
      )}
    </>
  );
}

/** A variation in running text, with its own variations in brackets. */
function Line({ tree, id, at, place, markOf, onSelect }: { tree: GameTree; id: number; at: number; place: (depth: number) => { white: boolean; number: number }; markOf: Props["markOf"]; onSelect: (id: number) => void }): ReactNode {
  const parts: ReactNode[] = [];
  let depth = pathTo(tree, id).length;
  let numbered = true;
  /** Other tries for the move just written. */
  let waiting: number[] = [];
  for (let now: number | undefined = id; now; depth++) {
    const { white, number } = place(depth);
    const label = markOf(now)?.assessment.label;
    const to: number = now;
    parts.push(
      <button key={to} type="button" aria-current={to === at ? "step" : undefined} onClick={() => onSelect(to)} className={cn("rounded-sm px-1 hover:bg-raised max-lg:min-h-9", to === at && "bg-ink text-canvas hover:bg-ink")}>
        {(white || numbered) && `${number}${white ? "." : "..."} `}
        {nodeAt(tree, to)!.san}
        {label && LOUD.includes(label) && <MoveMark label={label} className="ml-1 inline size-4 align-text-bottom" />}
        {label && <span className="sr-only"> {LABEL_TEXT[label].name}</span>}
      </button>,
    );
    for (const other of waiting)
      parts.push(
        <Fragment key={`v${other}`}>
          <span className="text-soft">(</span>
          <Line tree={tree} id={other} at={at} place={place} markOf={markOf} onSelect={onSelect} />
          <span className="text-soft">)</span>
        </Fragment>,
      );
    numbered = waiting.length > 0;
    const next: number[] = childrenOf(tree, to);
    waiting = next.slice(1);
    now = next[0];
  }
  return parts;
}
