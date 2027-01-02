"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { EmptyState, Loading, Notice, PageHeader } from "@/components/ui/state";
import { THEME_TEXT } from "@/domain/themes";
import { FilterBar } from "@/features/statistics/filters";
import { GameTable } from "@/features/statistics/game-table";
import { applyFilters, clockPressure, conversion, NO_FILTERS, phases, record, recurringErrors, type OwnGame } from "@/features/statistics/stats";
import { MIN_GAMES, pools, type Pool } from "@/features/statistics/strength";
import { useOwnGames } from "@/features/statistics/use-own-games";
import { formatDate, percent } from "@/lib/utils";

const TrendChart = dynamic(() => import("@/features/statistics/trend-chart"), { ssr: false, loading: () => <div className="h-52" /> });
const PHASE = { opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };
const SOURCE = { lichess: "Lichess", chesscom: "Chess.com", pgn: "PGN" } as Record<string, string>;

export function Dashboard() {
  const { games, own } = useOwnGames();
  const [filters, setFilters] = useState(NO_FILTERS);
  const shown = useMemo(() => (own ? applyFilters(own, filters) : []), [own, filters]);
  if (!games || !own) return <Loading />;
  const unassigned = games.length - own.length;
  const setup = (
    <>
      <Button asChild variant="primary">
        <Link href="/settings">Add your username</Link>
      </Button>
      <Button asChild>
        <Link href="/analyzer">Import a game</Link>
      </Button>
    </>
  );
  if (!own.length) {
    return (
      <EmptyState title={games.length ? "Which of these games are yours?" : "Your games will add up here"} action={setup}>
        {games.length
          ? "You have games saved, but none with your side chosen. Add your Chess.com or Lichess username, or open a game and choose your side under its details."
          : "Import a game you played. One is enough to start, and the picture gets clearer with more."}
      </EmptyState>
    );
  }
  return (
    <>
      <PageHeader title="Dashboard">Only games where you chose your side, or that match a username you saved.</PageHeader>
      <FilterBar games={own} value={filters} onChange={setFilters} />
      {unassigned > 0 && <p className="mt-3 text-sm text-soft">{unassigned === 1 ? "1 saved game is" : `${unassigned} saved games are`} left out because your side is not set.</p>}
      {shown.length === 0 ? <Notice className="mt-8">No games match these filters.</Notice> : <Stats games={shown} />}
    </>
  );
}

function Section({ title, sample, children }: { title: string; sample?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-lg">{title}</h2>
        {sample && <p className="figures text-sm text-soft">{sample}</p>}
      </div>
      {children}
    </section>
  );
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const PAGE = 25;

function Stats({ games }: { games: OwnGame[] }) {
  const [all, setAll] = useState(false);
  const r = record(games);
  const analyzed = games.filter((g) => g.analysis);
  const accurate = games.filter((g) => g.accuracy !== null);
  const { errors, byPhase, winning, saved, time } = useMemo(() => ({ errors: recurringErrors(games), byPhase: phases(games), ...conversion(games), time: clockPressure(games) }), [games]);
  const worst = Math.max(0.0001, ...byPhase.map((p) => p.averageLoss));
  const accuracyPoints = accurate.map((g, i) => ({ index: i, value: g.accuracy!, label: formatDate(g.game.playedAt), detail: `${g.game.white.name} – ${g.game.black.name}` }));
  const recent = accurate.slice(-10);
  return (
    <div className="mt-8 space-y-12">
      {errors.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-md bg-panel px-4 py-3">
          <p className="figures min-w-0 flex-1 basis-72">
            Where you lose the most: <span className="font-semibold">{THEME_TEXT[errors[0].theme].name}</span>, {errors[0].cost.toFixed(1)} points in {plural(errors[0].count, "error")}.
          </p>
          <Button asChild variant="primary" size="sm">
            <Link href="/training">Train on your mistakes</Link>
          </Button>
        </div>
      )}
      <div className="grid gap-x-12 gap-y-10 md:grid-cols-2">
      <Section title="Results" sample={plural(r.total, "finished game")}>
        {r.total === 0 ? (
          <p className="text-soft">These games have no recorded result.</p>
        ) : (
          <>
            <p className="figures text-lg">
              {plural(r.wins, "win")}, {plural(r.draws, "draw")}, {r.losses} {r.losses === 1 ? "loss" : "losses"}
              <span className="text-soft">, scoring {percent((r.wins + r.draws / 2) / r.total)}</span>
            </p>
            <div aria-hidden className="mt-3 flex h-3 gap-0.5">
              {(
                [
                  [r.wins, "#ece7dc"],
                  [r.draws, "#6f7f8c"],
                  [r.losses, "#0f1112"],
                ] as const
              ).map(([n, color], i) => n > 0 && <div key={i} style={{ flexGrow: n, background: color }} className="rounded-[2px] border border-line-strong" />)}
            </div>
          </>
        )}
      </Section>

      <Section title="Accuracy" sample={`${accurate.length} of ${plural(games.length, "game")} with enough analyzed moves`}>
        {accurate.length === 0 ? (
          <p className="text-soft">Open a game to have it analyzed. Accuracy needs at least five scored moves.</p>
        ) : (
          <>
            <p className="figures">
              {accurate.length === 1 ? `${accurate[0].accuracy!.toFixed(1)} in your only analyzed game.` : `Average ${(recent.reduce((s, g) => s + g.accuracy!, 0) / recent.length).toFixed(1)} over the last ${recent.length} games.`}
              {accurate.length < 5 && <span className="text-soft"> Too few games to call this a trend.</span>}
            </p>
            {accuracyPoints.length > 1 && <div className="mt-4"><TrendChart points={accuracyPoints} name="Accuracy by game" digits={1} domain={[Math.max(0, Math.floor(Math.min(...accuracyPoints.map((p) => p.value)) / 10) * 10 - 10), 100]} /></div>}
          </>
        )}
      </Section>
      </div>

      <Ratings games={games} />

      <Section title="What goes wrong" sample={`${plural(errors.reduce((s, e) => s + e.count, 0), "error")} in ${plural(analyzed.length, "analyzed game")}`}>
        {errors.length === 0 ? (
          <p className="text-soft">{analyzed.length ? "No errors were found in these games." : "Analyze your games to see which errors come back."}</p>
        ) : (
          <table className="figures w-full text-left">
            <thead className="text-sm text-soft">
              <tr className="border-b border-line">
                <th scope="col" className="py-2 font-normal">Pattern</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Times</th>
                <th scope="col" className="py-2 pr-3 text-right font-normal">Points given up</th>
                <th scope="col" className="hidden py-2 pl-6 font-normal sm:table-cell">Recent examples</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((e) => (
                <tr key={e.theme} className="border-b border-line/60 align-top">
                  <th scope="row" className="py-2 pr-3 font-medium">
                    {THEME_TEXT[e.theme].name}
                    <span className="block text-sm font-normal text-soft">{THEME_TEXT[e.theme].detail}</span>
                  </th>
                  <td className="py-2 pr-3 text-right">{e.count}</td>
                  <td className="py-2 pr-3 text-right">{e.cost.toFixed(1)}</td>
                  <td className="hidden space-x-3 py-2 pl-6 sm:table-cell">
                    {e.examples.map((x) => {
                      const move = games.find((g) => g.game.id === x.gameId)!.game.moves[x.ply - 1];
                      return (
                        <Link key={`${x.gameId}${x.ply}`} href={`/analyzer?game=${encodeURIComponent(x.gameId)}&ply=${x.ply}`} className="underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
                          {move.moveNumber}
                          {move.side === "w" ? "." : "..."} {move.san}
                        </Link>
                      );
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {errors.length > 0 && <p className="mt-2 text-sm text-soft">“Points given up” adds the expected score lost, where a won game is worth 1.</p>}
      </Section>

      {analyzed.length > 0 && (
        <Section title="Phases of the game" sample={plural(byPhase.reduce((s, p) => s + p.moves, 0), "scored move")}>
          <dl className="space-y-3">
            {byPhase.map((p) => (
              <div key={p.phase} className="grid grid-cols-[7rem_1fr] items-center gap-x-4 sm:grid-cols-[7rem_1fr_16rem]">
                <dt>{PHASE[p.phase]}</dt>
                <dd aria-hidden className="h-2.5 rounded-r-sm bg-emerald" style={{ width: `${(p.averageLoss / worst) * 100}%`, minWidth: p.moves ? 2 : 0 }} />
                <dd className="figures col-start-2 text-sm text-soft sm:col-start-3">{p.moves ? `${(p.averageLoss * 100).toFixed(1)}% lost per move, ${plural(p.errors, "serious error")} in ${p.moves}` : "No scored moves"}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      <div className="grid gap-10 md:grid-cols-2">
        <Section title="Winning and saving">
          <p className="figures">{winning.chances ? `You won ${winning.taken} of ${plural(winning.chances, "game")} where you had a clearly winning position.` : "No fully analyzed game reached a clearly winning position for you yet."}</p>
          <p className="figures mt-2">{saved.chances ? `You saved ${saved.taken} of ${plural(saved.chances, "game")} where you were clearly losing.` : "No fully analyzed game had you clearly losing yet."}</p>
          {winning.chances + saved.chances > 0 && winning.chances + saved.chances < 10 && <p className="mt-2 text-sm text-soft">A small sample, so read it as a list of games rather than a habit.</p>}
        </Section>
        <Section title="Time pressure" sample={time.games ? `${plural(time.games, "game")} with clocks` : undefined}>
          {time.games === 0 ? (
            <p className="text-soft">Needs analyzed games that include clock times. Lichess and Chess.com games usually do.</p>
          ) : time.low.moves < 10 ? (
            <p className="text-soft">You made {plural(time.low.moves, "scored move")} with little time left. At least 10 are needed for a comparison.</p>
          ) : (
            <p className="figures">
              With little time left, {percent(time.low.errors / time.low.moves)} of your {time.low.moves} moves were serious errors. With enough time it was {percent(time.normal.errors / Math.max(1, time.normal.moves))} of {time.normal.moves}.
            </p>
          )}
        </Section>
      </div>

      <Section title="Games">
        <GameTable games={games.map((g) => g.game)} limit={all ? undefined : PAGE} accuracy={new Map(games.map((g) => [g.game.id, g.accuracy]))} />
        {!all && games.length > PAGE && (
          <Button className="mt-4" onClick={() => setAll(true)}>
            Show all {games.length} games
          </Button>
        )}
      </Section>
    </div>
  );
}

function Ratings({ games }: { games: OwnGame[] }) {
  const all = pools(games);
  const [chosen, setChosen] = useState("");
  if (!all.length) return null;
  const key = (p: Pool) => `${p.source}|${p.speed}`;
  const pool = all.find((p) => key(p) === chosen) ?? all[0];
  const points = games.filter((g) => g.game.source === pool.source && g.speed === pool.speed && g.rating).map((g, i) => ({ index: i, value: g.rating!, label: formatDate(g.game.playedAt), detail: `${g.game.white.name} – ${g.game.black.name}` }));
  const s = pool.strength;
  return (
    <Section title="Rating" sample={`${plural(pool.games, "game")} in this group`}>
      <Select label="Site and time control" className="max-w-xs" value={key(pool)} onChange={(e) => setChosen(e.target.value)}>
        {all.map((p) => (
          <option key={key(p)} value={key(p)}>
            {SOURCE[p.source]}, {p.speed}
          </option>
        ))}
      </Select>
      <div className="mt-4">{points.length > 1 ? <TrendChart points={points} name={`${SOURCE[pool.source]} ${pool.speed} rating`} /> : null}</div>
      <dl className="figures mt-4 grid gap-x-10 gap-y-4 sm:grid-cols-3">
        <div>
          <dt className="text-sm text-soft">Rating in your latest game</dt>
          <dd className="text-lg font-semibold">{pool.latestRating ?? "Not in the PGN"}</dd>
          <dd className="text-sm text-soft">Set by {SOURCE[pool.source]}</dd>
        </div>
        <div>
          <dt className="text-sm text-soft">Performance, last 20 rated opponents</dt>
          <dd className="text-lg font-semibold">{pool.performance ?? "Needs 5 games"}</dd>
          <dd className="text-sm text-soft">Describes those results only</dd>
        </div>
        <div>
          <dt className="text-sm text-soft">Longer-term strength, experimental</dt>
          {s.status === "estimated" ? (
            <>
              <dd className="text-lg font-semibold">
                {s.low} to {s.high}
              </dd>
              <dd className="text-sm text-soft">
                95% range from {s.games} games, checked against {s.heldOut} it had not seen
              </dd>
            </>
          ) : (
            <dd className="text-sm text-soft">{s.status === "too-few" ? `Not shown. It needs ${MIN_GAMES} rated games in this group and there are ${s.games}.` : "Not shown. The estimate did not predict your newest games better than your average result."}</dd>
          )}
        </div>
      </dl>
    </Section>
  );
}
