"use client";
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Side } from "@/domain/game";
import type { Label } from "@/domain/scoring";
import { LABEL_LOOK, MoveMark } from "@/features/analysis/labels";
import { flight, FLIGHT_MS, origin } from "./flight";

/** `cue` goes up when the badge should make its entrance. Any other change shows it at rest at once. */
export type Badge = { label?: Label; cue: number; /** The piece is already on its square, so the badge need not wait. */ landed?: boolean };
type Props = Omit<Badge, "landed"> & { /** The played move as UCI. For castling this ends on the king. */ move?: string; orientation: Side; settleMs: number; still: boolean };

/** Sits over the squares and knows nothing about the pieces, so it can never get in the way of a drag. */
export function BoardBadge({ label, cue, move, orientation, settleMs, still }: Props) {
  const badge = useRef<HTMLSpanElement>(null);
  const seen = useRef(cue);
  const due = useRef(false);
  const square = move?.slice(2, 4);
  const file = square ? square.charCodeAt(0) - 97 : 0;
  const rank = square ? Number(square[1]) - 1 : 0;
  const column = orientation === "w" ? file : 7 - file;
  const row = orientation === "w" ? 7 - rank : rank;

  // Decided before the browser paints, so a badge that is about to arrive is never seen early.
  useLayoutEffect(() => {
    due.current = cue !== seen.current && !still && !!badge.current;
    seen.current = cue;
    if (due.current) badge.current!.style.visibility = "hidden";
  }, [cue, move, label, column, row, still]);

  useEffect(() => {
    const element = badge.current;
    if (!due.current || !element || !label) return;
    due.current = false;
    let running: Animation[] = [];
    // The board's own timer for the piece has the same length and was set just before this one, so the piece has landed when this runs.
    const timer = setTimeout(() => {
      element.style.visibility = "";
      running = enter(element, label, column, row);
    }, settleMs);
    const rest = () => {
      clearTimeout(timer);
      running.forEach((a) => a.cancel());
      element.style.visibility = "";
    };
    const width = element.parentElement!.clientWidth;
    const watcher = new ResizeObserver(() => element.parentElement?.clientWidth !== width && rest());
    watcher.observe(element.parentElement!);
    return () => {
      watcher.disconnect();
      rest();
    };
  }, [cue, move, label, column, row, still, settleMs]);

  return (
    <div aria-hidden className="badge-field">
      {label && square && (
        <span ref={badge} data-badge={label} data-at={square} style={{ "--column": column, "--row": row } as CSSProperties}>
          <MoveMark label={label} className="size-full" />
        </span>
      )}
    </div>
  );
}

function enter(element: HTMLElement, label: Label, column: number, row: number): Animation[] {
  const { arrival } = LABEL_LOOK[label];
  if (arrival === "flight") {
    const board = element.parentElement!.clientWidth;
    const size = element.offsetWidth;
    const from = origin(column, row);
    const frames = flight({ x: (from.x * board) / 8, y: (from.y * board) / 8 }, { x: element.offsetLeft + size / 2, y: element.offsetTop + size / 2 }, size, board);
    return [element.animate(frames, { duration: FLIGHT_MS })];
  }
  const options = { duration: arrival.ms, easing: arrival.easing };
  const parts = [...element.querySelectorAll("[data-part]")];
  return [element.animate(arrival.root, options), ...(arrival.parts ?? []).map((frames, i) => parts[i].animate(frames, options))];
}
