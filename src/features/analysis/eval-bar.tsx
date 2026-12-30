import { describePosition, positionExpected, shortPosition, type PositionEval } from "@/domain/evaluation";
import type { Side } from "@/domain/game";
import { cn } from "@/lib/utils";

/** White's share is always the light part. Flipping the board moves the ends, never the values. */
export function EvalBar({ value, orientation }: { value?: PositionEval; orientation: Side }) {
  const white = positionExpected(value, "w");
  return (
    <div role="img" aria-label={`Evaluation: ${describePosition(value)}`} data-white={white ?? ""} className={cn("relative w-6 shrink-0 overflow-hidden rounded-sm bg-[#0f1112] sm:w-7", white === null && "bg-line")}>
      {white !== null && (
        <div
          className="absolute inset-0 bg-[#ece7dc] transition-transform duration-300"
          style={{ transformOrigin: orientation === "w" ? "bottom" : "top", transform: `scaleY(${white})` }}
        />
      )}
      <span className={cn("figures absolute inset-x-0 text-center text-[0.625rem] font-semibold", (white ?? 0) >= 0.5 === (orientation === "w") ? "bottom-1" : "top-1", white === null ? "text-soft" : white >= 0.5 ? "text-[#15181a]" : "text-[#edeae2]")}>
        {shortPosition(value).replace("+", "").replace("−", "")}
      </span>
    </div>
  );
}
