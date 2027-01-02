import type { ReactNode } from "react";
import type { Side } from "@/domain/game";
import { cn } from "@/lib/utils";

export function TurnLine({ turn, note, over, children }: { turn: Side; note?: string; over?: boolean; children?: ReactNode }) {
  return (
    <div className="flex h-8 items-center gap-2 lg:h-9">
      {!over && <span aria-hidden className={cn("size-3 rounded-full border border-line-strong", turn === "w" ? "bg-[#ece7dc]" : "bg-[#0f1112]")} />}
      <span data-turn={turn} className="font-medium">
        {over ? "Game over" : `${turn === "w" ? "White" : "Black"} to move${note ? `, ${note}` : ""}`}
      </span>
      {children && <span className="ml-auto flex items-center gap-2 text-sm text-soft">{children}</span>}
    </div>
  );
}
