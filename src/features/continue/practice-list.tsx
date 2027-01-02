"use client";
import { Columns2, Download, Play, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/state";
import { draftOf } from "@/features/studio/editor/draft";
import { levelOf } from "@/features/studio/engine/levels";
import { spotAt, tipOf } from "@/features/studio/gameplay/tree";
import { useStore, useTable } from "@/features/storage/provider";
import { cn, formatDate } from "@/lib/utils";
import { challengesOf, GOAL, KINDS, progressOf, weaknesses } from "./challenges";
import { headline } from "./compare";
import { exportContinuation } from "./export";
import { readContinuation, startMove, title, wasHelped, type Continuation } from "./record";

const MiniBoard = dynamic(() => import("@/features/studio/components/mini-board"), { ssr: false, loading: () => <div className="aspect-square w-full rounded-sm bg-square-dark/40" /> });
const SHOWN = 4;

/** Readable continuations, the newest first. Damaged ones are counted and left alone. */
function useContinuations() {
  const rows = useTable("continuations");
  return useMemo(() => {
    if (!rows) return null;
    const read = rows.map(readContinuation);
    const good = read.filter((c) => c !== null).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { all: good, damaged: read.length - good.length };
  }, [rows]);
}

/** Games that go on from an imported one: the open ones to come back to, then the finished ones. Nothing at all before the first. */
export function PracticeList({ gameId }: { gameId?: string }) {
  const list = useContinuations();
  const [more, setMore] = useState(false);
  if (!list) return null;
  // A start without a move is not a game yet.
  const mine = list.all.filter((c) => (!gameId || c.original.gameId === gameId) && c.tree.children.length > 0);
  const open = mine.filter((c) => !c.result);
  const done = mine.filter((c) => c.result);
  if (!mine.length && !list.damaged) return null;
  return (
    <div className="space-y-10">
      {list.damaged > 0 && <Notice>{list.damaged === 1 ? "One continued game" : `${list.damaged} continued games`} could not be read and {list.damaged === 1 ? "is" : "are"} not shown. Nothing was deleted.</Notice>}
      {open.length > 0 && (
        <section aria-labelledby="continue-practicing">
          <h2 id="continue-practicing" className="text-lg">
            Continue practicing
          </h2>
          <ul className="mt-3 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {open.map((c) => (
              <Item key={c.id} c={c} />
            ))}
          </ul>
        </section>
      )}
      {done.length > 0 && (
        <section aria-labelledby="continued-games">
          <h2 id="continued-games" className="text-lg">
            Finished continuations
          </h2>
          <ul className="mt-3 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {done.slice(0, more ? undefined : SHOWN).map((c) => (
              <Item key={c.id} c={c} />
            ))}
          </ul>
          {done.length > SHOWN && !more && (
            <Button className="mt-4" onClick={() => setMore(true)}>
              Show all {done.length}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}

function Item({ c }: { c: Continuation }) {
  const store = useStore();
  const [deleting, setDeleting] = useState(false);
  const { fen, turn } = useMemo(() => spotAt(c.tree, tipOf(c.tree)), [c.tree]);
  const label = c.name || title(c);
  const own = c.player && !c.switched;
  return (
    <li className="grid grid-cols-[7.5rem_1fr] gap-3">
      <MiniBoard pieces={draftOf(fen).pieces} orientation={c.player ?? "w"} label={`Board of ${label}`} />
      <div className="min-w-0">
        <h3 className="text-base break-words">{label}</h3>
        {c.name && <p className="text-sm break-words text-soft">{title(c)}</p>}
        <p className="text-sm text-soft">
          From move {startMove(c)}. {c.mode === "free" ? "Both sides" : `${levelOf(c.level).name}, you are ${c.player === "w" ? "White" : "Black"}`}
        </p>
        <p className="text-sm">{c.result ? (own ? headline(c) : `Ended ${c.result.result}`) : `${turn === "w" ? "White" : "Black"} to move`}</p>
        <p className="text-sm text-soft">Played {formatDate(c.updatedAt)}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Button size="sm" asChild className="max-sm:h-11">
            <Link href={`/continue?id=${c.id}`} aria-label={`${c.result ? "Open" : "Resume"} ${label}, from move ${startMove(c)}`}>
              <Play aria-hidden /> {c.result ? "Open" : "Resume"}
            </Link>
          </Button>
          {c.result && (
            <Button size="sm" asChild className="max-sm:h-11">
              <Link href={`/continue/compare?id=${c.id}`} aria-label={`Compare ${label} with the original game`}>
                <Columns2 aria-hidden /> Compare
              </Link>
            </Button>
          )}
          <Icon label={`Download ${label} as PGN`} onClick={() => exportContinuation(c)}>
            <Download />
          </Icon>
          {deleting ? (
            <Button size="sm" variant="danger" autoFocus onBlur={() => setDeleting(false)} onClick={() => void store?.remove("continuations", c.id)} className="max-sm:h-11">
              Delete for good
            </Button>
          ) : (
            <Icon label={`Delete ${label}, from move ${startMove(c)}`} onClick={() => setDeleting(true)}>
              <Trash2 />
            </Icon>
          )}
        </div>
      </div>
    </li>
  );
}
const Icon = ({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) => (
  <Button variant="quiet" size="icon" aria-label={label} title={label} onClick={onClick} className="max-sm:size-11">
    {children}
  </Button>
);

/** The newest games are enough to choose from, and keep the page quick for large collections. */
const GAMES = 40;

/** Positions from the own games that are worth playing out. What was tried without success comes first. */
export function Challenges() {
  const games = useTable("games");
  const analyses = useTable("analyses");
  const list = useContinuations();
  const [more, setMore] = useState(false);
  const challenges = useMemo(() => {
    const byGame = new Map(analyses?.map((a) => [a.gameId, a]));
    return (games ?? [])
      .filter((g) => g.playerSide && byGame.has(g.id))
      .sort((a, b) => (b.playedAt ?? b.importedAt).localeCompare(a.playedAt ?? a.importedAt))
      .slice(0, GAMES)
      .flatMap((g) => challengesOf(g, byGame.get(g.id)));
  }, [games, analyses]);
  if (!list || !challenges.length) return null;
  const rows = challenges
    .map((challenge) => ({ challenge, p: progressOf(challenge.id, list.all, (c) => wasHelped(c.help)) }))
    .sort((a, b) => Number(a.p.successes > 0) - Number(b.p.successes > 0) || Number(b.p.attempts > 0) - Number(a.p.attempts > 0) || b.challenge.loss - a.challenge.loss);
  const weak = weaknesses(list.all);
  return (
    <section aria-labelledby="challenges">
      <h2 id="challenges" className="text-lg">
        Play it out
      </h2>
      <p className="mt-1 max-w-xl text-soft">Moments from your own games where a confirmed mistake changed the result. Play them to the end against the computer.</p>
      {weak.length > 0 && (
        <p className="mt-2 max-w-xl">
          Still difficult: {weak.map((w) => `${KINDS[w.kind].name.toLowerCase()} (${w.failed} of ${w.tried} not met)`).join(", ")}.
        </p>
      )}
      <ul className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {rows.slice(0, more ? undefined : SHOWN).map(({ challenge: { id, kind, game, ply, fen, side }, p }) => (
          <li key={id} className="grid grid-cols-[7.5rem_1fr] gap-3">
            <MiniBoard pieces={draftOf(fen).pieces} orientation={side} label={`${game.white.name} against ${game.black.name}, move ${fen.split(" ")[5]}`} />
            <div className="min-w-0">
              <h3 className="text-base">{KINDS[kind].text}</h3>
              <p className="text-sm break-words text-soft">
                {game.white.name} – {game.black.name}, move {fen.split(" ")[5]}. You are {side === "w" ? "White" : "Black"}.
              </p>
              <p className={cn("text-sm", p.successes ? "text-emerald" : "text-soft")}>{p.attempts ? standing(p) : GOAL[KINDS[kind].goal]}</p>
              <Button size="sm" asChild className="mt-1.5 max-sm:h-11">
                <Link href={`/analyzer?game=${encodeURIComponent(game.id)}&ply=${ply}&side=${side}&play=retry&challenge=${kind}`} aria-label={`${p.attempts ? "Try again" : "Take it on"}: ${KINDS[kind].text} ${game.white.name} against ${game.black.name}, move ${fen.split(" ")[5]}`}>
                  <Play aria-hidden /> {p.attempts ? "Try again" : "Take it on"}
                </Link>
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {rows.length > SHOWN && !more && (
        <Button className="mt-4" onClick={() => setMore(true)}>
          Show all {rows.length}
        </Button>
      )}
    </section>
  );
}

const BEST = { 1: "a win", 0.5: "a draw", 0: "a loss" } as Record<number, string>;
function standing(p: ReturnType<typeof progressOf>): string {
  const tries = `${p.attempts} ${p.attempts === 1 ? "try" : "tries"}`;
  const hints = p.hints ? `, ${p.hints} ${p.hints === 1 ? "hint" : "hints"}` : "";
  const how = p.successes ? `Met ${p.successes} of ${tries}${p.unassisted ? ", without help" : ""}, up to ${levelOf(p.level!).name}` : `Not met yet in ${tries}, best result ${BEST[p.best!]}`;
  return `${how}${hints}. Last on ${formatDate(p.lastAt!)}.`;
}
