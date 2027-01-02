"use client";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ArrowUpDown, FileText, FolderOpen, Grid2x2, Pause, Play, Swords } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Board, MoveInput, type BoardArrow } from "@/components/board";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { Notice, Progress } from "@/components/ui/state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { opposite, type Game, type Side } from "@/domain/game";
import { describePosition } from "@/domain/evaluation";
import { isCritical, isError, type Assessment } from "@/domain/scoring";
import { branchBefore, branchHere, canContinue, type Branch } from "@/features/continue/record";
import type { Kind } from "@/features/continue/challenges";
import { ContinueDialog } from "@/features/continue/setup-dialog";
import { ImportPanel } from "@/features/imports/import-panel";
import { loadBook, type Opening } from "@/features/openings/book";
import { MuteButton } from "@/features/sound/mute-button";
import { useReplaySound } from "@/features/sound/use-replay-sound";
import type { LocalStore } from "@/features/storage/store";
import { useMedia } from "@/lib/use-media";
import { cn, formatDate } from "@/lib/utils";
import { evalAt } from "./analyze-game";
import { EvalBar } from "./eval-bar";
import { MoveInsight, NextMove, Verdict } from "./insight";
import { labelAt } from "./labels";
import { Moments } from "./moments";
import { MoveList } from "./move-list";
import { Summary } from "./summary";
import { useEngine, useGameAnalysis, type AnalysisState } from "./use-game-analysis";
import { useBoardKeys, usePosition, type Position } from "./use-position";

const EvalGraph = dynamic(() => import("./eval-graph"), { ssr: false, loading: () => <div className="h-31" /> });

/** What the address asks for: where the analyzer was left, or a game to play on from. */
export type Opened = { ply?: number; side?: Side; tab?: string; scroll?: number; play?: "here" | "retry"; challenge?: Kind };
const TABS = { wide: ["moves", "moments"], narrow: ["moves", "insight", "graph", "game"] };
type Start = { kind: Branch["kind"]; /** The move to replace. */ ply?: number; challenge?: Kind };

/** Mounted once per game (keyed by ID), so switching games cancels work and starts clean. */
export function Workspace({ game, store, opened = {} }: { game: Game; store: LocalStore; opened?: Opened }) {
  const position = usePosition(game, opened.ply);
  const [orientation, setOrientation] = useState<Side>(opened.side ?? game.playerSide ?? "w");
  const [tab, setTab] = useState(opened.tab ?? "moves");
  const [starting, setStarting] = useState<Start | null>(opened.play ? { kind: opened.play, ply: opened.ply, challenge: opened.challenge } : null);
  const [importing, setImporting] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const getEngine = useEngine();
  const state = useGameAnalysis(game, store, getEngine);
  const { analysis, run, outdated, done } = state;
  const wide = useMedia("(min-width: 1024px)");
  const [opening, setOpening] = useState<Opening | null>(null);
  const flip = useCallback(() => setOrientation(opposite), []);
  useBoardKeys(position, flip);

  useEffect(() => {
    let current = true;
    loadBook()
      .then((book) => current && setOpening(book.find(position.mainFens)))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [position.mainFens]);

  // Back to where the page was scrolled before a game was played on from here.
  const scroll = useRef(opened.scroll ?? 0);
  useLayoutEffect(() => {
    if (scroll.current) window.scrollTo({ top: scroll.current });
    scroll.current = 0;
  }, []);

  const { ply, line, history } = position;
  const playable = useMemo(() => canContinue(game, history), [game, history]);
  const retry = (at: number) => setStarting({ kind: "retry", ply: at });
  const here = (at?: number) => {
    if (at !== undefined) position.go(at);
    setStarting({ kind: "here" });
  };
  // New results replace older ones position by position, so nothing on screen empties while the analysis runs.
  const fresh = run?.progress?.evals;
  const evals = fresh ? fresh.map((e, i) => e ?? analysis?.evals[i]) : (analysis?.evals ?? []);
  const value = line ? undefined : (fresh?.[ply] ?? evalAt(analysis, ply));
  // A side line and an analysis from an older version say nothing about the piece on the board.
  const label = line || outdated ? undefined : labelAt(game, analysis, ply);
  const played = analysis?.assessments[ply - 1];
  const turning = !!played && (isError(played) || isCritical(played));
  const still = useMedia("(prefers-reduced-motion: reduce)");
  useReplaySound({ game, position, label, missed: !!played?.missedOpportunity, still });
  // Playback gives a turning point more time than an ordinary move.
  const { playing, advance } = position;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(advance, turning ? 2600 : 1100);
    return () => clearTimeout(timer);
  }, [playing, advance, ply, turning]);
  const arrows = useMemo<BoardArrow[]>(() => {
    // The arrow is the best reply. At a turning point the badge has the board to itself, and after an error
    // the arrow would read as the move that should have been played. The reply stays in the text beside the board.
    if (line || turning) return [];
    const best = value?.lines[0]?.pv[0];
    return best ? [{ from: best.slice(0, 2), to: best.slice(2, 4), tone: "best" }] : [];
  }, [value, line, turning]);

  const player = (side: Side) => {
    const p = side === "w" ? game.white : game.black;
    const shown = [...game.moves.slice(0, line ? line.fromPly : ply)].reverse().find((m) => m.side === side)?.clock;
    return (
      <div className="flex h-8 items-center gap-2">
        <span aria-hidden className={cn("size-3 rounded-full border border-line-strong", side === "w" ? "bg-[#ece7dc]" : "bg-[#0f1112]")} />
        <span className="truncate font-medium">
          {p.title && <span className="text-soft">{p.title} </span>}
          {p.name}
        </span>
        <span className="figures text-soft">{p.rating}</span>
        {game.playerSide === side && <span className="text-soft">(you)</span>}
        {shown !== undefined && <span className="figures ml-auto rounded-sm bg-raised px-2 text-sm leading-6">{clock(shown)}</span>}
      </div>
    );
  };

  const board = (
    <div className="board-fit">
      {player(opposite(orientation))}
      <div className="flex gap-1.5">
        <EvalBar value={value} orientation={orientation} />
        <div className="min-w-0 flex-1">
          <Board fen={position.fen} orientation={orientation} lastMove={position.lastMove} arrows={arrows} badge={{ label, cue: position.cue, landed: position.action.landed }} onMove={position.play} label={`${game.white.name} against ${game.black.name}`} />
        </div>
      </div>
      {player(orientation)}
      <Controls position={position} flip={flip} onContinue={playable ? () => here() : undefined} />
    </div>
  );

  const at = line ? line.fromPly : ply;
  const moves = <MoveList game={game} analysis={analysis} ply={at} onSelect={position.go} onContinue={here} onRetry={retry} className={wide ? "min-h-0 flex-1" : "h-96"} />;
  const graph = evals.some(Boolean) && <EvalGraph game={game} evals={evals} assessments={run ? [] : (analysis?.assessments ?? [])} ply={at} onSelect={position.go} />;
  const verdict = <Verdict game={game} analysis={analysis} position={position} running={!!run} />;
  const why = (
    <div className="space-y-4">
      <MoveInsight game={game} analysis={analysis} position={position} onRetry={() => retry(ply)} />
      <NextMove game={game} evaluated={value} position={position} getEngine={getEngine} busy={!!run} />
      <MoveInput fen={position.fen} onMove={position.play} />
      {/* A copy of what is on the board now, side lines included. The game and its analysis stay as they are. */}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!playable} title={playable ? undefined : "The game is over here by the rules of chess"} onClick={() => here()}>
          <Swords aria-hidden /> Continue from here
        </Button>
        <Button size="sm" asChild>
          <Link href={`/studio?fen=${encodeURIComponent(position.fen)}&side=${orientation}`}>
            <Grid2x2 aria-hidden /> Open in Position Studio
          </Link>
        </Button>
      </div>
    </div>
  );
  const moments = analysis ? <Moments game={game} assessments={analysis.assessments} fens={position.mainFens} ply={at} onSelect={position.go} onContinue={here} onRetry={retry} /> : <p className="p-3 text-soft">{run ? "Critical moments appear here when the analysis is finished." : "Critical moments appear here after the analysis."}</p>;
  // On a phone the analysis status leaves the main column once there is nothing left to run.
  const settled = done && !run;
  // The first analysis of a game stands in front until it is finished, or until the person wants the board now.
  const waiting = !skipped && !!run && !analysis && !starting;
  const details = <Details game={game} store={store} opening={opening} state={state} controls={!waiting && (wide || settled)} onRetry={retry} onOpen={() => setImporting(true)} />;

  return (
    <>
      <h1 className="sr-only">
        {game.white.name} against {game.black.name}
      </h1>
      {wide ? (
        <div className="grid h-[calc(100dvh-3.5rem)] min-h-[34rem] grid-cols-[15rem_minmax(0,1fr)_22rem] gap-6 py-4 xl:grid-cols-[17rem_minmax(0,1fr)_26rem]">
          <aside aria-label="Game" className="overflow-y-auto pr-3 [scrollbar-width:thin]">
            {details}
          </aside>
          <div className="min-w-0">{board}</div>
          <aside aria-label="Analysis" className="flex min-h-0 flex-col gap-4">
            <div role="region" aria-label="Insight" className="flex min-h-0 flex-1 basis-1/2 flex-col">
              {verdict}
              <div role="group" aria-label="Details" tabIndex={0} className="mt-2 min-h-0 flex-1 overflow-y-auto pr-3 [scrollbar-width:thin]">
                {why}
              </div>
            </div>
            <Tabs value={TABS.wide.includes(tab) ? tab : "moves"} onValueChange={setTab} className="flex min-h-0 flex-1 basis-1/2 flex-col rounded-md bg-panel">
              <TabsList aria-label="Move views" className="px-1">
                <TabsTrigger value="moves">Moves</TabsTrigger>
                <TabsTrigger value="moments">Moments</TabsTrigger>
              </TabsList>
              <TabsContent value="moves" className="flex min-h-0 flex-1 flex-col">
                {moves}
              </TabsContent>
              <TabsContent value="moments" className="min-h-0 flex-1 overflow-y-auto">
                {moments}
              </TabsContent>
            </Tabs>
            {graph}
          </aside>
        </div>
      ) : (
        <div className="space-y-3 py-1 pb-10">
          {board}
          {verdict}
          {!settled && !waiting && <AnalysisControls state={state} />}
          <Tabs value={TABS.narrow.includes(tab) ? tab : "moves"} onValueChange={setTab}>
            <TabsList aria-label="Analysis views">
              <TabsTrigger value="moves">Moves</TabsTrigger>
              <TabsTrigger value="insight">Insight</TabsTrigger>
              <TabsTrigger value="graph">Graph</TabsTrigger>
              <TabsTrigger value="game">Game</TabsTrigger>
            </TabsList>
            {/* Every tab is at least as tall as the move list, so changing tabs never scrolls the board. */}
            <TabsContent value="moves" className="min-h-96">
              {moves}
            </TabsContent>
            <TabsContent value="insight" className="min-h-96 pt-4">
              {why}
            </TabsContent>
            <TabsContent value="graph" className="min-h-96 space-y-3 pt-4">
              {graph}
              {moments}
            </TabsContent>
            <TabsContent value="game" className="min-h-96 pt-4">
              {details}
            </TabsContent>
          </Tabs>
        </div>
      )}
      <Dialog open={waiting} onOpenChange={() => setSkipped(true)} title="Analyzing the game" description={`${game.white.name} against ${game.black.name}`} className="max-w-md">
        <RunProgress run={run} />
        <p className="mt-5">Want to look around now? You get the best moves right away, and the full analysis keeps running beside the board.</p>
        <Button variant="primary" className="mt-4 w-full" onClick={() => setSkipped(true)}>
          Quick analyze
        </Button>
      </Dialog>
      {starting && (
        <StartFrom
          key={`${starting.kind}${starting.ply}`}
          start={starting}
          game={game}
          state={state}
          position={position}
          back={{ ply, side: orientation, tab, scroll: typeof window === "undefined" ? 0 : window.scrollY }}
          store={store}
          onClose={() => {
            setStarting(null);
            // A reload should not ask again.
            if (opened.play) window.history.replaceState(null, "", `/analyzer?game=${encodeURIComponent(game.id)}&ply=${ply}&side=${orientation}`);
          }}
        />
      )}
      <Dialog open={importing} onOpenChange={setImporting} title="Open another game" className="max-w-2xl">
        <ImportPanel onDone={() => setImporting(false)} />
      </Dialog>
    </>
  );
}

/** Turns "here" and "this move" into an exact position. Nothing in the game or its analysis changes. */
function StartFrom({ start, game, state, position, back, store, onClose }: { start: Start; game: Game; state: AnalysisState; position: Position; back: { ply: number; side: Side; tab: string; scroll: number }; store: LocalStore; onClose: () => void }) {
  const { analysis, outdated } = state;
  const { ply, line, history } = position;
  const replaced = start.kind === "retry" ? game.moves[(start.ply ?? 0) - 1] : undefined;
  if (start.kind === "retry" && !replaced) return null;
  const labelOf = (at: number) => (outdated ? undefined : labelAt(game, analysis, at));
  const branch = replaced ? branchBefore(game, replaced.ply, labelOf(replaced.ply)) : branchHere(game, line ? line.fromPly : ply, history);
  if (!canContinue(game, branch.before)) return null;
  const value = line && !replaced ? undefined : evalAt(analysis, branch.ply);
  const last = !replaced && !line ? game.moves[ply - 1] : undefined;
  return (
    <ContinueDialog
      game={game}
      branch={branch}
      after={last && { san: last.san, label: labelOf(ply) }}
      evaluation={value && `${describePosition(value)}.`}
      challenge={start.challenge && replaced ? { id: `${game.id}#${replaced.ply}`, kind: start.challenge } : undefined}
      back={back}
      store={store}
      onClose={onClose}
    />
  );
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

function Controls({ position, flip, onContinue }: { position: Position; flip: () => void; /** Absent where the game is over by rule. */ onContinue?: () => void }) {
  const items: [string, ReactNode, () => void, string?][] = [
    ["First position", <ChevronFirst key="i" />, () => position.edge(false), "Home"],
    ["Previous move", <ChevronLeft key="i" />, () => position.step(-1), "Left arrow"],
    [position.playing ? "Pause" : "Play the game", position.playing ? <Pause key="i" /> : <Play key="i" />, position.togglePlay],
    ["Next move", <ChevronRight key="i" />, () => position.step(1), "Right arrow"],
    ["Last position", <ChevronLast key="i" />, () => position.edge(true), "End"],
    ["Flip board", <ArrowUpDown key="i" />, flip, "F"],
  ];
  return (
    <div role="group" aria-label="Replay" className="mt-1 grid grid-cols-8 gap-1.5">
      {items.map(([label, icon, action, key]) => (
        <Button key={label} aria-label={label} title={key ? `${label} (${key})` : label} onClick={action} disabled={label === "Play the game" && !!position.line} className="w-full px-0">
          {icon}
        </Button>
      ))}
      <MuteButton className="w-full px-0" />
      <Button aria-label="Continue from here" title={onContinue ? "Continue from here: play on from this position" : "The game is over here"} disabled={!onContinue} onClick={onContinue} className="w-full px-0">
        <Swords />
      </Button>
    </div>
  );
}

/** Rounded up, so the wait never turns out longer than it said by much. */
const timeLeft = (seconds: number) => (seconds < 55 ? `${Math.max(10, Math.ceil(seconds / 10) * 10)} seconds` : `${Math.ceil(seconds / 60)} min`);

/** How far the analysis is. Each stage goes by its own pace: confirming the key moves takes about as long as the first pass. */
function RunProgress({ run }: { run: AnalysisState["run"] }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const p = run?.progress;
  const confirming = p?.stage === "verifying";
  const share = !p ? 0 : (p.done / p.total + (confirming ? 1 : 0)) / 2;
  const seconds = run ? (now - (run.confirmingAt ?? run.startedAt)) / 1000 : 0;
  const counted = p ? p.done - (confirming ? 1 : 0) : 0;
  const left = p && counted > 0 && seconds > 3 ? (seconds / counted) * (p.total - p.done + (confirming ? 0 : p.total)) : null;
  return (
    <div className="space-y-2">
      <p className="figures text-sm text-soft">
        {!p ? "Starting the engine" : confirming ? `Confirming key move ${p.done} of ${p.total}` : `Position ${p.done} of ${p.total}`}
        {left !== null && `, about ${timeLeft(left)} left`}
      </p>
      <Progress label="Analysis progress" value={share} />
    </div>
  );
}

function AnalysisControls({ state }: { state: AnalysisState }) {
  const { analysis, run, error, start, cancel, loaded, done } = state;
  if (run || !loaded) {
    return (
      <div aria-live="off">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium">Analyzing the game</p>
          <Button size="sm" onClick={cancel}>
            Cancel
          </Button>
        </div>
        <RunProgress run={run} />
      </div>
    );
  }
  const depths = analysis?.evals.filter((e) => e && !e.terminal).map((e) => e!.depth) ?? [];
  const early = analysis?.evals.filter((e) => e && !e.reachedTarget).length ?? 0;
  if (done) {
    return (
      <p className="figures text-sm text-soft">
        Analysis complete{depths.length > 0 && `, depth ${Math.min(...depths)}${Math.max(...depths) > Math.min(...depths) ? ` to ${Math.max(...depths)}` : ""}`}.{early > 0 && ` ${early} positions hit the time limit first.`}
      </p>
    );
  }
  const partial = analysis?.status === "partial";
  return (
    <div className="space-y-3">
      {error ? (
        <Notice tone="error">{error} Finished positions are kept.</Notice>
      ) : partial ? (
        <Notice>This analysis was stopped after {depths.length} of {analysis.evals.length} positions. Continuing reuses the finished ones.</Notice>
      ) : (
        <Notice>{analysis ? "These labels come from an earlier, simpler analysis." : "This game has not been analyzed yet."}</Notice>
      )}
      <Button variant="primary" className="w-full" onClick={() => void start()}>
        {error ? "Try again" : partial ? "Continue" : "Analyze game"}
      </Button>
    </div>
  );
}

const number = (m: Game["moves"][number]) => `${m.moveNumber}${m.side === "w" ? "." : "..."} ${m.san}`;
const costliest = (assessments: Assessment[], side: Side) => assessments.filter((a) => a.side === side && (a.label === "mistake" || a.label === "blunder")).sort((a, b) => b.loss! - a.loss!)[0];

function Details({ game, store, opening, state, controls, onOpen, onRetry }: { game: Game; store: LocalStore; opening: Opening | null; state: AnalysisState; controls: boolean; onOpen: () => void; onRetry: (ply: number) => void }) {
  const worst = game.playerSide && !state.outdated ? costliest(state.analysis?.assessments ?? [], game.playerSide) : undefined;
  const facts: [string, ReactNode][] = [
    ["Result", `${game.result === "*" ? "Not recorded" : game.result}${game.termination ? `, ${game.termination}` : ""}`],
    ["Played", formatDate(game.playedAt)],
    ["Time control", game.timeControl ?? "Unknown"],
    ["Opening", opening ? `${opening.eco} ${opening.name}` : "Not in the opening catalogue"],
    ["Source", game.url ? <a className="underline underline-offset-4" href={game.url} rel="noreferrer" target="_blank">{game.source === "lichess" ? "Lichess" : "Chess.com"}</a> : "PGN"],
  ];
  return (
    <div className="space-y-5">
      {controls && <AnalysisControls state={state} />}
      {state.analysis && <Summary game={game} assessments={state.analysis.assessments} />}
      {worst && (
        <div>
          <p className="text-sm text-soft">Your costliest move was {number(game.moves[worst.ply - 1])}.</p>
          <Button size="sm" className="mt-1.5" onClick={() => onRetry(worst.ply)}>
            <Swords aria-hidden /> Try a different move
          </Button>
        </div>
      )}
      <dl className="space-y-2 text-sm">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt className="text-soft">{term}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <Select label="Which side were you?" value={game.playerSide ?? ""} onChange={(e) => void store.put("games", { ...game, playerSide: (e.target.value || undefined) as Side | undefined })}>
        <option value="">Neither, or not set</option>
        <option value="w">White, {game.white.name}</option>
        <option value="b">Black, {game.black.name}</option>
      </Select>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onOpen}>
          <FolderOpen aria-hidden /> Open another game
        </Button>
        <Button size="sm" asChild>
          <Link href={`/reports/view?game=${encodeURIComponent(game.id)}`}>
            <FileText aria-hidden /> Report and export
          </Link>
        </Button>
      </div>
    </div>
  );
}
