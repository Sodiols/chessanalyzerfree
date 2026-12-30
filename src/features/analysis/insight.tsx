"use client";
import { RotateCcw, Search, Square } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { describePosition, formatScore, type EngineLine } from "@/domain/evaluation";
import { explainMove, LABEL_TEXT } from "@/domain/explain";
import { formatLine, lineToSan, terminalOf, type Game } from "@/domain/game";
import { isError } from "@/domain/scoring";
import { cn, messageOf } from "@/lib/utils";
import { evalAt, type GameAnalysis } from "./analyze-game";
import { EngineAborted } from "./engine/types";
import { LABEL_TONE } from "./labels";
import type { GetEngine } from "./use-game-analysis";
import type { Position } from "./use-position";

const CONFIDENCE = { verified: "Confirmed by a second, deeper search", single: "From one search", limited: "Search ended early, so treat this as approximate", none: "Not evaluated" };

/** What happened on the selected move, looking back from the position before it. */
export function MoveInsight({ game, analysis, position }: { game: Game; analysis: GameAnalysis | null; position: Position }) {
  const { ply, line } = position;
  const move = game.moves[ply - 1];
  const a = analysis?.assessments[ply - 1];
  if (line) return null;
  if (!move) return <p className="text-soft">This is the starting position. Step through the moves with the arrow keys or the buttons under the board.</p>;
  if (!a) return <p className="text-soft">Analyze the game to see how {move.san} compares with the alternatives.</p>;
  const fenBefore = position.mainFens[ply - 1];
  const e = explainMove(move, fenBefore, a);
  return (
    <section aria-label="The move played" className="space-y-3">
      <div>
        <h2 className="flex flex-wrap items-baseline gap-x-2 text-base">
          <span className="figures">
            {move.moveNumber}
            {move.side === "w" ? "." : "..."} {move.san}
          </span>
          {a.label && (
            <span className={cn("text-sm font-semibold", LABEL_TONE[a.label])}>
              <span aria-hidden>{LABEL_TEXT[a.label].symbol}</span> {LABEL_TEXT[a.label].name}
            </span>
          )}
          {a.missedOpportunity && <span className="text-sm text-soft">Missed opportunity</span>}
        </h2>
        <p className="mt-1">{e.headline}</p>
        {e.points.length > 0 && (
          <ul className="mt-1.5 space-y-1 text-soft">
            {e.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
      {e.better && <LineRow title={`Better move here, instead of ${move.san}`} text={e.better.text} action={`Show ${e.better.san} on the board`} onOpen={() => position.openLine(ply - 1, e.better!.line)} />}
      {e.reply && a.loss! > 0.05 && <LineRow title="What it allowed" text={e.reply.text} action={`Show the reply ${e.reply.san} on the board`} onOpen={() => position.openLine(ply - 1, e.reply!.line, 2)} />}
      {isError(a) && (
        <Button asChild>
          <Link href={`/training/retry?game=${encodeURIComponent(game.id)}&ply=${ply}`}>
            <RotateCcw aria-hidden /> Retry this position
          </Link>
        </Button>
      )}
      <p className="text-sm text-soft">
        {CONFIDENCE[a.confidence]}
        {a.best && `, depth ${a.best.depth}`}.
      </p>
    </section>
  );
}

function LineRow({ title, text, action, onOpen }: { title: string; text: string; action: string; onOpen: () => void }) {
  return (
    <div className="border-l-2 border-line-strong pl-3">
      <h3 className="text-sm font-medium text-soft">{title}</h3>
      <button type="button" onClick={onOpen} className="figures mt-0.5 text-left underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
        {text}
        <span className="sr-only">. {action}</span>
      </button>
    </div>
  );
}

/** What to play from the position on the board now. Always about the side to move, never about the move just played. */
export function NextMove({ game, analysis, position, getEngine, busy }: { game: Game; analysis: GameAnalysis | null; position: Position; getEngine: GetEngine; busy: boolean }) {
  const { fen, line, ply, history } = position;
  const key = history.join(" ");
  const [live, setLive] = useState<{ key: string; lines: EngineLine[]; depth: number; done: boolean } | null>(null);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [key]);

  const terminal = terminalOf(fen);
  const stored = line ? undefined : evalAt(analysis, ply);
  const current = live?.key === key ? live : null;
  const lines = current?.lines ?? stored?.lines ?? [];
  const depth = current?.depth ?? stored?.depth;
  const searching = !!current && !current.done;
  const mover = fen.split(" ")[1] === "w" ? "White" : "Black";

  const search = async () => {
    controller.current?.abort();
    const own = (controller.current = new AbortController());
    setError("");
    setLive({ key, lines: [], depth: 0, done: false });
    try {
      const engine = await getEngine();
      const result = await engine.analyzePosition({ startFen: game.startFen, moves: history, depth: 20, moveTimeMs: 8000, multiPv: 3, signal: own.signal }, (p) => !own.signal.aborted && setLive({ key, lines: p.lines, depth: p.depth, done: false }));
      setLive({ key, lines: result.lines, depth: result.depth, done: true });
    } catch (e) {
      if (controller.current === own) setLive((l) => l && { ...l, done: true });
      if (!(e instanceof EngineAborted)) setError(messageOf(e));
    }
  };

  return (
    <section aria-label="Best next move" className="space-y-2 border-t border-line pt-3">
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 className="text-base">{terminal ? "The game is over" : `Best next move for ${mover}`}</h2>
        {!terminal &&
          (searching ? (
            <Button size="sm" onClick={() => controller.current?.abort()}>
              <Square aria-hidden /> Stop
            </Button>
          ) : (
            <Button size="sm" onClick={search} disabled={busy} title={busy ? "Available when the game analysis is finished" : undefined}>
              <Search aria-hidden /> Look deeper
            </Button>
          ))}
      </div>
      {terminal ? (
        <p className="text-soft">{describePosition({ ply, depth: 0, reachedTarget: true, lines: [], terminal })}. There is no next move.</p>
      ) : lines.length ? (
        <>
          <ol className="space-y-1">
            {lines.map((l) => (
              <li key={l.rank} className="grid grid-cols-[3.5rem_1fr] gap-2">
                <span className="figures font-semibold">{formatScore(l.score)}</span>
                <button
                  type="button"
                  onClick={() => (line ? position.openLine(line.fromPly, [...line.moves.slice(0, line.index), ...l.pv.slice(0, 8)], line.index + 1) : position.openLine(ply, l.pv.slice(0, 8)))}
                  className="figures truncate text-left hover:text-emerald"
                >
                  {formatLine(fen, l.pv.slice(0, 8))}
                  <span className="sr-only">. Show {lineToSan(fen, l.pv)[0]} on the board</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="text-sm text-soft" aria-live="polite">
            {searching ? `Searching, depth ${depth}` : `Depth ${depth}`}. Scores are from White’s side.
          </p>
        </>
      ) : (
        <p className="text-soft">{searching ? "Starting the engine…" : "Not evaluated yet."}</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-blunder">
          {error}
        </p>
      )}
    </section>
  );
}
