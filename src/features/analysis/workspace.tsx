"use client";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ArrowUpDown, FileText, FolderOpen, Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Board, MoveInput, type BoardArrow } from "@/components/board";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { Notice, Progress } from "@/components/ui/state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { opposite, type Game, type Side } from "@/domain/game";
import { isCritical, isError } from "@/domain/scoring";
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
import { PROFILES, type ProfileId } from "./profiles";
import { Summary } from "./summary";
import { useEngine, useGameAnalysis, type AnalysisState } from "./use-game-analysis";
import { useBoardKeys, usePosition, type Position } from "./use-position";

const EvalGraph = dynamic(() => import("./eval-graph"), { ssr: false, loading: () => <div className="h-31" /> });

/** Mounted once per game (keyed by ID), so switching games cancels work and starts clean. */
export function Workspace({ game, store, initialPly, initialSide }: { game: Game; store: LocalStore; initialPly?: number; initialSide?: Side }) {
  const position = usePosition(game, initialPly);
  const [orientation, setOrientation] = useState<Side>(initialSide ?? game.playerSide ?? "w");
  const [importing, setImporting] = useState(false);
  const getEngine = useEngine();
  const state = useGameAnalysis(game, store, getEngine);
  const { analysis, run, outdated } = state;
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

  const { ply, line } = position;
  const evals = run?.progress?.evals ?? analysis?.evals ?? [];
  const value = line ? undefined : run ? run.progress?.evals[ply] : evalAt(analysis, ply);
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
    const best = evalAt(analysis, ply)?.lines[0]?.pv[0];
    return best ? [{ from: best.slice(0, 2), to: best.slice(2, 4), tone: "best" }] : [];
  }, [analysis, ply, line, turning]);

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
      <Controls position={position} flip={flip} />
    </div>
  );

  const at = line ? line.fromPly : ply;
  const moves = <MoveList game={game} analysis={analysis} ply={at} onSelect={position.go} className={wide ? "min-h-0 flex-1" : "h-96"} />;
  const graph = evals.some(Boolean) && <EvalGraph game={game} evals={evals} assessments={run ? [] : (analysis?.assessments ?? [])} ply={at} onSelect={position.go} />;
  const verdict = <Verdict game={game} analysis={analysis} position={position} />;
  const why = (
    <div className="space-y-4">
      <MoveInsight game={game} analysis={analysis} position={position} />
      <NextMove game={game} analysis={analysis} position={position} getEngine={getEngine} busy={!!run} />
      <MoveInput fen={position.fen} onMove={position.play} />
    </div>
  );
  const moments = analysis ? <Moments game={game} assessments={analysis.assessments} fens={position.mainFens} ply={at} onSelect={position.go} /> : <p className="p-3 text-soft">Critical moments appear here after the analysis.</p>;
  // On a phone the analysis button leaves the main column once there is nothing left to run.
  const settled = analysis?.status === "complete" && !outdated && !run && !state.error;
  const details = <Details game={game} store={store} opening={opening} state={state} controls={wide || settled} onOpen={() => setImporting(true)} />;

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
            <Tabs defaultValue="moves" className="flex min-h-0 flex-1 basis-1/2 flex-col rounded-md bg-panel">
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
          {!settled && <AnalysisControls state={state} />}
          <Tabs defaultValue="moves">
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
      <Dialog open={importing} onOpenChange={setImporting} title="Open another game" className="max-w-2xl">
        <ImportPanel onDone={() => setImporting(false)} />
      </Dialog>
    </>
  );
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

function Controls({ position, flip }: { position: Position; flip: () => void }) {
  const items: [string, ReactNode, () => void, string?][] = [
    ["First position", <ChevronFirst key="i" />, () => position.edge(false), "Home"],
    ["Previous move", <ChevronLeft key="i" />, () => position.step(-1), "Left arrow"],
    [position.playing ? "Pause" : "Play the game", position.playing ? <Pause key="i" /> : <Play key="i" />, position.togglePlay],
    ["Next move", <ChevronRight key="i" />, () => position.step(1), "Right arrow"],
    ["Last position", <ChevronLast key="i" />, () => position.edge(true), "End"],
    ["Flip board", <ArrowUpDown key="i" />, flip, "F"],
  ];
  return (
    <div role="group" aria-label="Replay" className="mt-1 grid grid-cols-7 gap-1.5">
      {items.map(([label, icon, action, key]) => (
        <Button key={label} aria-label={label} title={key ? `${label} (${key})` : label} onClick={action} disabled={label === "Play the game" && !!position.line} className="w-full px-0">
          {icon}
        </Button>
      ))}
      <MuteButton className="w-full px-0" />
    </div>
  );
}

function AnalysisControls({ state }: { state: AnalysisState }) {
  const { analysis, run, error, start, cancel, outdated, loaded } = state;
  const [profile, setProfile] = useState<ProfileId>("quick");
  const [now, setNow] = useState(0);
  const running = !!run;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);

  if (run) {
    const p = run.progress;
    const seconds = Math.max(0, Math.round((now - run.startedAt) / 1000));
    const depth = p?.evals[p.ply]?.depth;
    return (
      <div className="space-y-2" aria-live="off">
        <div className="flex items-center justify-between gap-2">
          <p className="figures text-sm">
            {!p ? "Starting the engine" : p.stage === "positions" ? `Position ${p.done} of ${p.total}` : `Confirming key move ${p.done} of ${p.total}`}
            <span className="block text-soft">
              {depth ? `Depth ${depth}, ` : ""}
              {seconds}s
            </span>
          </p>
          <Button size="sm" onClick={cancel}>
            Cancel
          </Button>
        </div>
        <Progress label="Analysis progress" value={!p ? 0 : p.stage === "positions" ? (0.8 * p.done) / p.total : 0.8 + (0.2 * p.done) / p.total} />
      </div>
    );
  }
  const chosen = PROFILES[analysis?.status === "partial" ? analysis.profile : profile];
  const done = analysis?.status === "complete" && !outdated;
  const depths = analysis?.evals.filter((e) => e && !e.terminal).map((e) => e!.depth) ?? [];
  const early = analysis?.evals.filter((e) => e && !e.reachedTarget).length ?? 0;
  return (
    <div className="space-y-3">
      {analysis?.status === "partial" && <Notice>This analysis was stopped after {depths.length} of {analysis.evals.length} positions. Continuing reuses the finished ones.</Notice>}
      {outdated && <Notice>This analysis was made by an earlier version. Analyze again for current labels.</Notice>}
      {error && <Notice tone="error">{error} Finished positions are kept.</Notice>}
      <div className="flex gap-2">
        <Select label="Analysis depth" hideLabel className="min-w-0 flex-1" value={profile} onChange={(e) => setProfile(e.target.value as ProfileId)}>
          {Object.values(PROFILES).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Button variant={done ? "secondary" : "primary"} disabled={!loaded} onClick={() => void start(analysis?.status === "partial" ? analysis.profile : profile)}>
          {analysis?.status === "partial" ? "Continue" : done ? "Analyze again" : "Analyze game"}
        </Button>
      </div>
      {!done && <p className="text-sm text-soft">{chosen.hint}</p>}
      {done && depths.length > 0 && (
        <p className="figures text-sm text-soft">
          {PROFILES[analysis.profile].name} analysis, completed depth {Math.min(...depths)}
          {Math.max(...depths) > Math.min(...depths) && ` to ${Math.max(...depths)}`}.{early > 0 && ` ${early} positions hit the time limit first.`}
        </p>
      )}
    </div>
  );
}

function Details({ game, store, opening, state, controls, onOpen }: { game: Game; store: LocalStore; opening: Opening | null; state: AnalysisState; controls: boolean; onOpen: () => void }) {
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
