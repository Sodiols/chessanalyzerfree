import { LABEL_TEXT } from "@/domain/explain";
import type { Game } from "@/domain/game";
import { summarize, type Assessment, type Label } from "@/domain/scoring";
import { MoveMark } from "./labels";

const ROWS: Label[] = ["brilliant", "great", "best", "excellent", "good", "book", "forced", "inaccuracy", "mistake", "blunder"];

export function Summary({ game, assessments }: { game: Game; assessments: Assessment[] }) {
  const w = summarize(assessments, "w");
  const b = summarize(assessments, "b");
  const rows = ROWS.filter((l) => w.counts[l] || b.counts[l]);
  return (
    <div>
      <table className="figures w-full table-fixed text-sm">
        <caption className="sr-only">Move quality for each player</caption>
        <thead>
          <tr className="border-b border-line text-left">
            <th scope="col" className="py-1.5 font-normal text-soft">
              Move quality
            </th>
            <th scope="col" className="w-[4.75rem] truncate py-1.5 pl-2 text-right font-medium" title={game.white.name}>
              {game.white.name}
            </th>
            <th scope="col" className="w-[4.75rem] truncate py-1.5 pl-2 text-right font-medium" title={game.black.name}>
              {game.black.name}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-line">
            <th scope="row" className="py-1.5 text-left font-medium">
              Accuracy
            </th>
            {[w, b].map((s, i) => (
              <td key={i} className="py-1.5 text-right text-lg font-semibold">
                {s.accuracy === null ? <span className="text-sm font-normal text-soft">Too few</span> : s.accuracy.toFixed(1)}
              </td>
            ))}
          </tr>
          {rows.map((l) => (
            <tr key={l}>
              <th scope="row" className="py-[3px] text-left font-normal">
                <span className="flex items-center gap-2">
                  <MoveMark label={l} className="size-4.5" /> {LABEL_TEXT[l].name}
                </span>
              </th>
              <td className="text-right">{w.counts[l] ?? 0}</td>
              <td className="text-right">{b.counts[l] ?? 0}</td>
            </tr>
          ))}
          {(w.missedOpportunities > 0 || b.missedOpportunities > 0) && (
            <tr className="border-t border-line">
              <th scope="row" className="py-1.5 text-left font-normal">
                Missed opportunities
              </th>
              <td className="text-right">{w.missedOpportunities}</td>
              <td className="text-right">{b.missedOpportunities}</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="mt-2 text-sm text-soft">Accuracy is this app’s own measure, from {w.scored + b.scored} scored moves. It is not comparable with other sites and is not a rating.</p>
    </div>
  );
}
