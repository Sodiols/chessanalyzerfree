import { ContextMenu } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { shortPosition } from "@/domain/evaluation";
import { LABEL_TEXT } from "@/domain/explain";
import type { Game, GameMove } from "@/domain/game";
import { readableComment } from "@/domain/pgn";
import { isError, type Assessment } from "@/domain/scoring";
import { canContinue } from "@/features/continue/record";
import { cn } from "@/lib/utils";
import { evalAt, type GameAnalysis } from "./analyze-game";
import { LABEL_LOOK, MoveMark } from "./labels";

type Props = { game: Game; analysis: GameAnalysis | null; ply: number; onSelect: (ply: number) => void; /** Both play on: after the move, or from before it. */ onContinue: (ply: number) => void; onRetry: (ply: number) => void; className?: string };

/** Laid out like a score sheet. The line under a move is as long as the expected score it gave up. */
export function MoveList({ game, analysis, ply, onSelect, onContinue, onRetry, className }: Props) {
  /** The move the menu was opened on, by mouse, by a long press or from the keyboard. */
  const [target, setTarget] = useState<number | null>(null);
  const aim = (e: { target: EventTarget }) => setTarget(Number((e.target as Element).closest?.<HTMLElement>("[data-ply]")?.dataset.ply) || null);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>("[aria-current]");
    if (!box) return;
    // Scrolls the list only, never the page.
    if (!row) box.scrollTop = 0;
    else {
      const offset = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (offset < 0 || offset > box.clientHeight - 48) box.scrollTop += offset - box.clientHeight / 2;
    }
  }, [ply]);

  const rows: { number: number; w?: GameMove; b?: GameMove }[] = [];
  for (const move of game.moves) {
    if (move.side === "w" || !rows.length) rows.push({ number: move.moveNumber });
    rows.at(-1)![move.side] = move;
  }
  const over = useMemo(() => !!target && !canContinue(game, game.moves.slice(0, target).map((m) => m.uci)), [game, target]);
  const aimed = target ? analysis?.assessments[target - 1] : undefined;
  const item = "cursor-pointer rounded-sm px-3 py-2 outline-none data-[disabled]:cursor-default data-[disabled]:text-soft data-[highlighted]:bg-raised";
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild onPointerDownCapture={aim} onContextMenuCapture={aim}>
        <ol ref={list} aria-label="Moves" className={cn("figures overflow-y-auto overscroll-contain [scrollbar-width:thin]", className)} tabIndex={-1}>
          {rows.map((row) => {
            const comments = [row.w, row.b].flatMap((m) => (readableComment(m?.comment) ? [`${m!.san}: ${readableComment(m!.comment)}`] : []));
            return (
              <li key={row.w?.ply ?? row.b?.ply} className="border-b border-line/60">
                <div className="grid grid-cols-[2.75rem_1fr_1fr] items-stretch">
                  <span className="self-center pl-2 text-sm text-soft">{row.number}</span>
                  {row.w ? <Cell move={row.w} analysis={analysis} assessment={analysis?.assessments[row.w.ply - 1]} active={ply === row.w.ply} onSelect={onSelect} /> : <span className="self-center px-2 text-soft">…</span>}
                  {row.b && <Cell move={row.b} analysis={analysis} assessment={analysis?.assessments[row.b.ply - 1]} active={ply === row.b.ply} onSelect={onSelect} />}
                </div>
                {comments.length > 0 && <p className="px-2 pb-1.5 pl-11 text-sm break-words text-soft">{comments.join(" ")}</p>}
              </li>
            );
          })}
        </ol>
      </ContextMenu.Trigger>
      {target && (
        <ContextMenu.Portal>
          <ContextMenu.Content aria-label={`Move ${game.moves[target - 1].san}`} className="z-50 min-w-52 rounded-md border border-line bg-panel p-1 shadow-2xl">
            {aimed && (isError(aimed) || aimed.missedOpportunity) && (
              <ContextMenu.Item className={item} onSelect={() => onRetry(target)}>
                Try a different move
              </ContextMenu.Item>
            )}
            <ContextMenu.Item className={item} disabled={over} onSelect={() => onContinue(target)}>
              Continue from here
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      )}
    </ContextMenu.Root>
  );
}

function Cell({ move, assessment: a, analysis, active, onSelect }: { move: GameMove; assessment?: Assessment; analysis: GameAnalysis | null; active: boolean; onSelect: (ply: number) => void }) {
  const label = a?.label;
  // Ordinary moves stay plain so the turning points stand out. The selected move always shows the badge that is on the board.
  const quiet = !active && (label === "good" || label === "excellent" || label === "book" || label === "best" || label === "forced");
  const value = evalAt(analysis, move.ply);
  return (
    <button
      type="button"
      data-ply={move.ply}
      aria-current={active ? "step" : undefined}
      onClick={() => onSelect(move.ply)}
      className={cn("relative flex h-9 min-w-0 items-center gap-1.5 px-2 text-left hover:bg-raised", active && "bg-ink text-canvas hover:bg-ink")}
    >
      <span className="font-medium">{move.san}</span>
      {label && !quiet && <MoveMark label={label} className="size-4.5" />}
      {label && <span className="sr-only">{LABEL_TEXT[label].name}</span>}
      {value && <span className={cn("ml-auto text-xs", !active && "text-soft")}>{shortPosition(value)}</span>}
      {!!a?.loss && a.loss > 0.01 && (
        <span aria-hidden className="absolute bottom-0 left-2 h-0.5" style={{ width: `calc((100% - 1rem) * ${Math.min(1, a.loss * 2)})`, background: label ? LABEL_LOOK[label].fill : "var(--color-line-strong)" }} />
      )}
    </button>
  );
}
