"use client";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ArrowUpDown, FileText, FolderOpen, Undo2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Board, MoveInput, type BoardArrow } from "@/components/board";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { Notice, Progress } from "@/components/ui/state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lineToSan, opposite, type Game, type Side } from "@/domain/game";
import { ImportPanel } from "@/features/imports/import-panel";
import { loadBook, type Opening } from "@/features/openings/book";
import type { LocalStore } from "@/features/storage/store";
import { useMedia } from "@/lib/use-media";
import { cn, formatDate } from "@/lib/utils";
import { evalAt } from "./analyze-game";
import { EvalBar } from "./eval-bar";
import { MoveInsight, NextMove } from "./insight";
import { Moments } from "./moments";
import { MoveList } from "./move-list";
import { PROFILES, type ProfileId } from "./profiles";
import { Summary } from "./summary";
import { useEngine, useGameAnalysis, type AnalysisState } from "./use-game-analysis";
import { useBoardKeys, usePosition, type Position } from "./use-position";

const EvalGraph = dynamic(() => import("./eval-graph"), { ssr: false, loading: () => <div className="h-34" /> });

/** Mounted once per game (keyed by ID), so switching games cancels work and starts clean. */
export function Workspace({ game, store, initialPly, initialSide }: { game: Game; store: LocalStore; initialPly?: number; initialSide?: Side }) {
  const position = usePosition(game, initialPly);
  const [orientation, setOrientation] = useState<Side>(initialSide ?? game.playerSide ?? "w");
  const [importing, setImporting] = useState(false);
  const getEngine = useEngine();
  const state = useGameAnalysis(game, store, getEngine);
  const { analysis, run } = state;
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
  const arrows = useMemo<BoardArrow[]>(() => {
    if (line) return [];
    const best = evalAt(analysis, ply)?.lines[0]?.pv[0];
    return best ? [{ from: best.slice(0, 2), to: best.slice(2, 4), tone: "best" }] : [];
  }, [analysis, ply, line]);

  const player = (side: Side) => {
    const p = side === "w" ? game.white : game.black;
    const shown = [...game.moves.slice(0, line ? line.fromPly : ply)].reverse().find((m) => m.side === side)?.clock;
    return (
      <div className="flex h-8 items-center gap-2 text-sm">
        <span aria-hidden className={cn("size-3 rounded-full border border-line-strong", side === "w" ? "bg-[#ece7dc]" : "bg-[#0f1112]")} />
        <span className="truncate font-medium">
          {p.title && <span className="text-soft">{p.title} </span>}
          {p.name}
        </span>
        <span className="figures text-soft">{p.rating}</span>
        {game.playerSide === side && <span className="text-soft">(you)</span>}
        {shown !== undefined && <span className="figures ml-auto rounded-sm bg-raised px-2 py-0.5">{clock(shown)}</span>}
      </div>
    );
  };

  const board = (
    <div className="board-fit">
      {player(opposite(orientation))}
      <div className="flex gap-1.5">
        <EvalBar value={value} orientation={orientation} />
        <div className="min-w-0 flex-1">
          <Board fen={position.fen} orientation={orientation} lastMove={position.lastMove} arrows={arrows} onMove={position.play} label={`${game.white.name} against ${game.black.name}`} />
        </div>
      </div>
      {player(orientation)}
      <Controls position={position} flip={flip} />
    </div>
  );

  const moves = <MoveList game={game} analysis={analysis} ply={line ? line.fromPly : ply} onSelect={position.go} className={wide ? "min-h-40 flex-1" : "max-h-96"} />;
  const graph = evals.some(Boolean) && <EvalGraph game={game} evals={evals} assessments={run ? [] : (analysis?.assessments ?? [])} ply={line ? line.fromPly : ply} onSelect={position.go} />;
  const insight = (
    <div className="space-y-4">
      {line && <LineBanner position={position} />}
      <MoveInsight game={game} analysis={analysis} position={position} />
      <NextMove game={game} analysis={analysis} position={position} getEngine={getEngine} busy={!!run} />
      <MoveInput fen={position.fen} onMove={position.play} />
    </div>
  );
  const moments = analysis ? <Moments game={game} assessments={analysis.assessments} fens={position.mainFens} ply={ply} onSelect={position.go} /> : <p className="p-3 text-soft">Critical moments appear here after the analysis.</p>;
  const details = <Details game={game} store={store} opening={opening} state={state} onOpen={() => setImporting(true)} />;

  return (
    <>
      <h1 className="sr-only">
        {game.white.name} against {game.black.name}
      </h1>
      {wide ? (
        <div className="grid h-[calc(100dvh-3.5rem)] min-h-[34rem] grid-cols-[15rem_minmax(0,1fr)_22rem] gap-5 py-4 xl:grid-cols-[17rem_minmax(0,1fr)_26rem]">
          <aside aria-label="Game" className="overflow-y-auto pr-1">
            {details}
          </aside>
          <div className="min-w-0">{board}</div>
          <aside aria-label="Analysis" className="flex min-h-0 flex-col gap-3">
            {graph}
            <Tabs defaultValue="moves" className="flex min-h-0 flex-1 basis-1/2 flex-col rounded-md border border-line bg-panel">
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
            <div className="min-h-0 flex-1 basis-1/2 overflow-y-auto pr-1" tabIndex={0} role="region" aria-label="Insight">
              {insight}
            </div>
          </aside>
        </div>
      ) : (
        <div className="space-y-4 py-2 pb-10">
          {board}
          <AnalysisControls state={state} />
          {graph}
          <Tabs defaultValue="moves">
            <TabsList aria-label="Analysis views">
              <TabsTrigger value="moves">Moves</TabsTrigger>
              <TabsTrigger value="insight">Insight</TabsTrigger>
              <TabsTrigger value="moments">Moments</TabsTrigger>
              <TabsTrigger value="game">Game</TabsTrigger>
            </TabsList>
            <TabsContent value="moves">{moves}</TabsContent>
            <TabsContent value="insight" className="pt-4">
              {insight}
            </TabsContent>
            <TabsContent value="moments">{moments}</TabsContent>
            <TabsContent value="game" className="pt-4">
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
    ["Next move", <ChevronRight key="i" />, () => position.step(1), "Right arrow"],
    ["Last position", <ChevronLast key="i" />, () => position.edge(true), "End"],
    ["Flip board", <ArrowUpDown key="i" />, flip, "F"],
  ];
  return (
    <div role="group" aria-label="Replay" className="mt-1 grid grid-cols-5 gap-1.5">
      {items.map(([label, icon, action, key]) => (
        <Button key={label} aria-label={label} title={`${label} (${key})`} onClick={action} className="w-full px-0">
          {icon}
        </Button>
      ))}
    </div>
  );
}

function LineBanner({ position }: { position: Position }) {
  const line = position.line!;
  const sans = lineToSan(position.mainFens[line.fromPly], line.moves);
  return (
    <div role="status" className="rounded-md border border-emerald/60 bg-emerald/10 p-3">
      <p className="text-sm font-medium">You are exploring a side line. The recorded game is unchanged.</p>
      <p className="figures mt-1 flex flex-wrap gap-x-2">
        {sans.map((san, i) => (
          <button key={i} type="button" onClick={() => position.openLine(line.fromPly, line.moves, i + 1)} className={cn("rounded-sm px-1 hover:bg-raised", i + 1 === line.index && "bg-emerald-deep text-white")}>
            {san}
          </button>
        ))}
      </p>
      <Button size="sm" className="mt-2" onClick={position.exitLine}>
        <Undo2 aria-hidden /> Back to the game
      </Button>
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

function Details({ game, store, opening, state, onOpen }: { game: Game; store: LocalStore; opening: Opening | null; state: AnalysisState; onOpen: () => void }) {
  const wide = useMedia("(min-width: 1024px)");
  const facts: [string, ReactNode][] = [
    ["Result", `${game.result === "*" ? "Not recorded" : game.result}${game.termination ? `, ${game.termination}` : ""}`],
    ["Played", formatDate(game.playedAt)],
    ["Time control", game.timeControl ?? "Unknown"],
    ["Opening", opening ? `${opening.eco} ${opening.name}` : "Not in the opening catalogue"],
    ["Source", game.url ? <a className="underline underline-offset-4" href={game.url} rel="noreferrer" target="_blank">{game.source === "lichess" ? "Lichess" : "Chess.com"}</a> : "PGN"],
  ];
  return (
    <div className="space-y-5">
      {wide && <AnalysisControls state={state} />}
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
