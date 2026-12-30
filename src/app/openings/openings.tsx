"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Board } from "@/components/board";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading, PageHeader } from "@/components/ui/state";
import { formatLine, positionKey, positionsOf, START_FEN, type Side } from "@/domain/game";
import { buildRepertoire, openingStats, REPERTOIRE_PLIES } from "@/features/openings/repertoire";
import { sounds } from "@/features/sound/manager";
import { landing, pieceSound } from "@/features/sound/plan";
import { useOwnGames } from "@/features/statistics/use-own-games";
import { cn, percent } from "@/lib/utils";

export function Openings() {
  const { games, own } = useOwnGames();
  const [side, setSide] = useState<Side>("w");
  const [path, setPath] = useState<string[]>([]);
  const book = useMemo(() => buildRepertoire(own ?? [], side), [own, side]);
  const stats = useMemo(() => openingStats((own ?? []).filter((g) => g.side === side)), [own, side]);
  useEffect(() => {
    sounds.prepare("board");
    return sounds.cancel;
  }, []);
  if (!games || !own) return <Loading />;
  if (!own.length) {
    return (
      <EmptyState title="No openings to show yet" action={<Button asChild variant="primary"><Link href={games.length ? "/settings" : "/analyzer"}>{games.length ? "Add your username" : "Import a game"}</Link></Button>}>
        This page is built from games you played. {games.length ? "Your saved games do not say which side was yours yet." : "Import one and choose your side to begin."}
      </EmptyState>
    );
  }
  const fen = positionsOf(START_FEN, path.map((uci) => ({ uci }))).at(-1)!;
  const node = book.get(positionKey(fen));
  const count = own.filter((g) => g.side === side).length;
  const play = (uci: string, dropped = false) => {
    sounds.play([{ sound: pieceSound(fen, uci) ?? "move", at: landing(dropped) }]);
    setPath([...path, uci]);
  };
  const back = (to: string[]) => {
    sounds.play([{ sound: "putBack", at: landing() }]);
    setPath(to);
  };
  return (
    <>
      <PageHeader title="Openings">What you play, taken only from your own games. Different move orders that reach the same position are counted together.</PageHeader>
      <div role="group" aria-label="Color" className="mb-6 flex gap-1 border-b border-line">
        {(["w", "b"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => (setSide(s), setPath([]))} className={cn("-mb-px h-10 border-b-2 px-3 text-sm", side === s ? "border-emerald font-semibold" : "border-transparent text-soft hover:text-ink")}>
            As {s === "w" ? "White" : "Black"}
          </button>
        ))}
      </div>
      {count === 0 ? (
        <p className="text-soft">You have no games as {side === "w" ? "White" : "Black"} yet.</p>
      ) : (
        <>
          <div className="grid items-start gap-8 md:grid-cols-[minmax(0,27rem)_1fr]">
            <div>
              <Board fen={fen} orientation={side} lastMove={path.at(-1)} onMove={(uci, dropped) => (node?.moves.some((m) => m.uci === uci) ? play(uci, dropped) : sounds.play([{ sound: "putBack", at: 0 }]))} label="Repertoire position" />
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={!path.length} onClick={() => back(path.slice(0, -1))}>
                  Back one move
                </Button>
                <Button size="sm" variant="quiet" disabled={!path.length} onClick={() => back([])}>
                  Start again
                </Button>
              </div>
            </div>
            <section aria-label="Moves from this position">
              <h2 className="figures text-lg">{path.length ? formatLine(START_FEN, path) : "Starting position"}</h2>
              {!node ? (
                <p className="mt-2 text-soft">{path.length >= REPERTOIRE_PLIES ? "The repertoire covers the first 12 moves." : "None of your games continued from here."}</p>
              ) : (
                <table className="figures mt-3 w-full text-left">
                  <caption className="mb-2 text-left text-sm text-soft">{node.mine ? "Moves you chose" : "Moves you faced"}</caption>
                  <thead className="text-sm text-soft">
                    <tr className="border-b border-line">
                      <th scope="col" className="py-2 font-normal">Move</th>
                      <th scope="col" className="py-2 text-right font-normal">Games</th>
                      <th scope="col" className="py-2 text-right font-normal">Your score</th>
                      {node.mine && <th scope="col" className="py-2 text-right font-normal">Marked as error</th>}
                      <th scope="col" className="py-2 text-right font-normal">Example</th>
                    </tr>
                  </thead>
                  <tbody>
                    {node.moves.map((m) => (
                      <tr key={m.uci} className="border-b border-line/60">
                        <th scope="row" className="py-1.5 font-medium">
                          <button type="button" onClick={() => play(m.uci)} className="underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
                            {m.san}
                          </button>
                        </th>
                        <td className="py-1.5 text-right">{m.count}</td>
                        <td className="py-1.5 text-right">{m.scored ? percent(m.points / m.scored) : "–"}</td>
                        {node.mine && <td className={cn("py-1.5 text-right", m.errors > 0 ? "text-mistake" : "text-soft")}>{m.errors}</td>}
                        <td className="py-1.5 text-right">
                          <Link href={`/analyzer?game=${encodeURIComponent(m.examples[0].gameId)}&ply=${m.examples[0].ply}`} aria-label={`Open a game with ${m.san}`} className="underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
                            Open
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
          <section className="mt-12">
            <h2 className="mb-3 text-xl">Openings by name</h2>
            <div className="overflow-x-auto">
              <table className="figures w-full text-left">
                <thead className="text-sm text-soft">
                  <tr className="border-b border-line">
                    <th scope="col" className="py-2 font-normal">Opening</th>
                    <th scope="col" className="py-2 text-right font-normal">Games</th>
                    <th scope="col" className="py-2 text-right font-normal">Your score</th>
                    <th scope="col" className="py-2 text-right font-normal">Accuracy</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.map((o) => (
                    <tr key={o.name} className="border-b border-line/60">
                      <th scope="row" className="py-1.5 pr-3 font-normal">
                        <span className="mr-2 text-soft">{o.eco}</span>
                        {o.name}
                      </th>
                      <td className="py-1.5 text-right">{o.games}</td>
                      <td className="py-1.5 pl-3 text-right">{o.scored ? percent(o.points / o.scored) : "–"}</td>
                      <td className="py-1.5 pl-3 text-right">{o.accuracy?.toFixed(1) ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-sm text-soft">Names come from the public-domain lichess-org/chess-openings catalogue. Scores from only a few games say little about an opening.</p>
          </section>
        </>
      )}
    </>
  );
}
