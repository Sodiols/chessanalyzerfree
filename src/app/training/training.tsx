"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board } from "@/components/board";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading, Notice, PageHeader, Progress } from "@/components/ui/state";
import { THEME_TEXT } from "@/domain/themes";
import { EngineAborted } from "@/features/analysis/engine/types";
import { Challenges, PracticeList } from "@/features/continue/practice-list";
import { useEngine } from "@/features/analysis/use-game-analysis";
import { sounds } from "@/features/sound/manager";
import { useStore, useTable } from "@/features/storage/provider";
import { evalCache } from "@/features/storage/store";
import { Exercise, type Result } from "@/features/training/exercise";
import { candidates, makePuzzle } from "@/features/training/generate";
import { Reveal } from "@/features/training/reveal";
import { addDays, buildQueue, localDay, nextSchedule, progress } from "@/features/training/schedule";
import type { Puzzle } from "@/features/training/types";
import { messageOf } from "@/lib/utils";

const BATCH = 12;
const checkedKey = (gameId: string, ply: number) => `training-p1:${gameId}:${ply}`;

export function Training() {
  const store = useStore();
  const [games, analyses, puzzles, schedules, attempts, prefs] = [useTable("games"), useTable("analyses"), useTable("puzzles"), useTable("schedules"), useTable("attempts"), useTable("prefs")];
  const getEngine = useEngine();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  /** Kept while an exercise is open, so saving the attempt does not swap it for the next one. */
  const [current, setCurrent] = useState<{ puzzle: Puzzle; attemptId: string } | null>(null);
  const [today, setToday] = useState(() => localDay(new Date()));
  useEffect(() => {
    const check = () => setToday(localDay(new Date()));
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);

  const waiting = useMemo(() => {
    if (!games || !analyses || !puzzles || !prefs) return [];
    const checked = new Set(prefs.map((p) => p.key));
    const byGame = new Map(analyses.map((a) => [a.gameId, a]));
    return games.flatMap((game) => {
      const analysis = byGame.get(game.id);
      return analysis ? candidates(game, analysis).filter((c) => !checked.has(checkedKey(game.id, c.ply))).map((candidate) => ({ game, candidate })) : [];
    }).sort((a, b) => b.candidate.assessment.loss! - a.candidate.assessment.loss!);
  }, [games, analyses, puzzles, prefs]);

  const queue = useMemo(() => (puzzles && schedules && games ? buildQueue(puzzles, schedules, new Map(games.flatMap((g) => (g.playedAt ? [[g.id, g.playedAt] as const] : []))), today) : []), [puzzles, schedules, games, today]);

  const generate = useCallback(async () => {
    if (!store) return;
    const own = (controller.current = new AbortController());
    const batch = waiting.slice(0, BATCH);
    const existing = new Set((await store.all("puzzles")).map((p) => p.id));
    let made = 0;
    setMessage(null);
    setRun({ done: 0, total: batch.length });
    try {
      const engine = await getEngine();
      const cache = evalCache(store);
      for (const [i, { game, candidate }] of batch.entries()) {
        const puzzle = await makePuzzle(engine, cache, game, candidate, own.signal);
        if (typeof puzzle !== "string" && !existing.has(puzzle.id)) {
          existing.add(puzzle.id);
          await store.put("puzzles", puzzle);
          made++;
        }
        await store.put("prefs", { key: checkedKey(game.id, candidate.ply), value: typeof puzzle === "string" ? puzzle : "made" });
        setRun({ done: i + 1, total: batch.length });
      }
      const rejected = batch.length - made;
      setMessage({ tone: "info", text: `${made === 1 ? "1 exercise is" : `${made} exercises are`} ready.${rejected ? ` ${rejected} ${rejected === 1 ? "position was" : "positions were"} left out because the best move was not clear enough. You can still retry them from the game.` : ""}` });
    } catch (e) {
      if (!(e instanceof EngineAborted)) setMessage({ tone: "error", text: messageOf(e) });
    } finally {
      setRun(null);
    }
  }, [store, waiting, getEngine]);

  if (!store || !games || !analyses || !puzzles || !schedules || !attempts) return <Loading />;

  const open = (puzzle?: Puzzle) => setCurrent(puzzle ? { puzzle, attemptId: crypto.randomUUID() } : null);
  const finish = async (result: Result) => {
    if (!current) return;
    const attempt = { id: current.attemptId, puzzleId: current.puzzle.id, at: new Date().toISOString(), ...result };
    try {
      if (await store.get("attempts", attempt.id)) return;
      await store.put("attempts", attempt);
      await store.put("schedules", nextSchedule(await store.get("schedules", attempt.puzzleId), attempt, localDay(new Date())));
    } catch (e) {
      setMessage({ tone: "error", text: messageOf(e) });
    }
  };

  if (current) {
    const { puzzle } = current;
    const game = games.find((g) => g.id === puzzle.gameId);
    const next = queue.find((p) => p.id !== puzzle.id);
    const due = schedules.find((s) => s.puzzleId === puzzle.id)?.due;
    return (
      <div className="pt-8 pb-10">
        <div className="mb-5 flex items-center justify-between">
          <h1 className="text-lg">Exercise</h1>
          <Button size="sm" variant="quiet" onClick={() => open()}>
            Stop training
          </Button>
        </div>
        {message?.tone === "error" && <Notice tone="error" className="mb-4">{message.text}</Notice>}
        <Exercise
          key={current.attemptId}
          fen={puzzle.fen}
          side={puzzle.side}
          solution={puzzle.solution}
          onFinish={(r) => void finish(r)}
          reveal={() =>
            game ? (
              <>
                <Reveal
                  game={game}
                  ply={puzzle.ply}
                  fen={puzzle.fen}
                  solution={puzzle.solution}
                  assessment={analyses.find((a) => a.gameId === game.id)?.assessments[puzzle.ply - 1]}
                  action={
                    next ? (
                      <Button variant="primary" onClick={() => open(next)}>
                        Next exercise
                      </Button>
                    ) : (
                      <Button variant="primary" onClick={() => (open(), setTimeout(() => sounds.play([{ sound: "session", at: 0 }])))}>
                        Finish
                      </Button>
                    )
                  }
                />
                {due && <p className="text-sm text-soft">Comes back {due === addDays(today, 1) ? "tomorrow" : `on ${due}`}.</p>}
              </>
            ) : null
          }
        />
      </div>
    );
  }

  const played = (
    <div className="mt-14 space-y-12 border-t border-line pt-8 empty:hidden">
      <Challenges />
      <PracticeList />
    </div>
  );
  const analyzed = new Set(analyses.map((a) => a.gameId));
  const unassigned = games.some((g) => analyzed.has(g.id) && !g.playerSide);
  if (!puzzles.length && !waiting.length) {
    return (
      <>
      <EmptyState title="Nothing to train yet" action={<Button asChild variant="primary"><Link href="/analyzer">Import a game</Link></Button>}>
        {unassigned
          ? "Exercises come from your own mistakes, so the app needs to know which side you played. Open an analyzed game and choose your side under the game details."
          : "Exercises are made from your own confirmed mistakes. Import a game you played and choose your side. It is analyzed when you open it."}
      </EmptyState>
        {played}
      </>
    );
  }
  const p = progress(attempts);
  const upcoming = schedules.filter((s) => s.due > today).map((s) => s.due).sort()[0];
  const themes = [...new Set(queue.map((x) => x.theme))].slice(0, 3);
  return (
    <>
      <PageHeader title="Training">Decisions from your own games, checked by a deeper search. The ones that cost most and happen most often come first.</PageHeader>
      {message && <Notice tone={message.tone} className="mb-6">{message.text}</Notice>}
      <div className="grid items-start gap-x-14 gap-y-10 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="space-y-8">
          <section>
            <h2 className="figures text-lg">{queue.length === 0 ? "Nothing is due today" : queue.length === 1 ? "1 exercise is due" : `${queue.length} exercises are due`}</h2>
            {queue.length > 0 ? (
              <>
                <p className="mt-1 text-soft">Mostly {themes.map((t) => THEME_TEXT[t].name.toLowerCase()).join(", ")}.</p>
                <Button variant="primary" className="mt-4" disabled={!!run} onClick={() => open(queue[0])}>
                  Start training
                </Button>
              </>
            ) : (
              <p className="mt-1 text-soft">{upcoming ? `The next review is on ${upcoming}.` : "Make exercises from your analyzed games below."}</p>
            )}
          </section>
          {(waiting.length > 0 || run) && (
            <section className="border-t border-line pt-6">
              <h2 className="text-lg">Make new exercises</h2>
              <p className="mt-1 max-w-xl text-soft">
                {waiting.length === 1 ? "1 mistake has" : `${waiting.length} mistakes have`} not been checked yet. Each one is searched deeply to make sure there is a clear answer, which can take up to a minute.
              </p>
              {run ? (
                <div className="mt-4 max-w-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="figures text-sm">
                      Checking position {Math.min(run.done + 1, run.total)} of {run.total}
                    </span>
                    <Button size="sm" onClick={() => controller.current?.abort()}>
                      Cancel
                    </Button>
                  </div>
                  <Progress value={run.done / run.total} label="Checking positions" />
                </div>
              ) : (
                <Button className="mt-4" onClick={() => void generate()}>
                  {waiting.length > BATCH ? `Check the next ${BATCH}` : "Check them"}
                </Button>
              )}
            </section>
          )}
        </div>
        <div className="space-y-8">
        {queue[0] && (
          <section aria-label="Next position">
            <Board fen={queue[0].fen} orientation={queue[0].side} label="Next exercise" />
            <p className="mt-2 text-sm text-soft">Next up. You are {queue[0].side === "w" ? "White" : "Black"}.</p>
          </section>
        )}
        {p.attempts > 0 && (
          <aside aria-label="Training record">
            <h2 className="text-lg">Your record</h2>
            <dl className="figures mt-2 grid grid-cols-[1fr_auto] gap-y-1">
              <dt className="text-soft">Exercises tried</dt>
              <dd>{p.exercises}</dd>
              <dt className="text-soft">Solved on the first try</dt>
              <dd>{p.firstTry}</dd>
              <dt className="text-soft">Attempts in total</dt>
              <dd>{p.attempts}</dd>
              <dt className="text-soft">Hints used</dt>
              <dd>{p.hints}</dd>
            </dl>
          </aside>
        )}
        </div>
      </div>
      {played}
    </>
  );
}
