import Link from "next/link";
import { timeClass, type Game } from "@/domain/game";
import { formatDate } from "@/lib/utils";

const newest = (a: Game, b: Game) => (b.playedAt ?? b.importedAt).localeCompare(a.playedAt ?? a.importedAt);

export function GameTable({ games, limit, accuracy }: { games: Game[]; limit?: number; accuracy?: Map<string, number | null> }) {
  const rows = [...games].sort(newest).slice(0, limit);
  return (
    <div className="overflow-x-auto">
      <table className="figures w-full text-left">
        <thead className="text-sm text-soft">
          <tr className="border-b border-line">
            <th scope="col" className="py-2 pr-3 font-normal">Players</th>
            <th scope="col" className="py-2 pr-3 font-normal">Result</th>
            {accuracy && <th scope="col" className="py-2 pr-3 font-normal">Accuracy</th>}
            <th scope="col" className="hidden py-2 pr-3 font-normal sm:table-cell">Time control</th>
            <th scope="col" className="py-2 font-normal">Played</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.id} className="border-b border-line/60">
              <td className="max-w-72 py-2 pr-3">
                <Link href={`/analyzer?game=${encodeURIComponent(g.id)}`} className="underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
                  {g.white.name} – {g.black.name}
                </Link>
              </td>
              <td className="py-2 pr-3">{g.result === "*" ? "–" : g.result === "1/2-1/2" ? "½–½" : g.result}</td>
              {accuracy && <td className="py-2 pr-3">{accuracy.get(g.id)?.toFixed(1) ?? "–"}</td>}
              <td className="hidden py-2 pr-3 text-soft sm:table-cell">{timeClass(g.timeControl)}</td>
              <td className="py-2 whitespace-nowrap text-soft">{formatDate(g.playedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
