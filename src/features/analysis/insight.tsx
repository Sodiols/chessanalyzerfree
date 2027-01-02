"use client";
import { RotateCcw, Search, Square, Swords, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { describePosition, formatScore, type EngineLine, type PositionEval } from "@/domain/evaluation";
import { explainMove, LABEL_TEXT } from "@/domain/explain";
import { formatLine, lineToSan, terminalOf, type Game } from "@/domain/game";
import { isError } from "@/domain/scoring";
import { cn, messageOf } from "@/lib/utils";
import type { GameAnalysis } from "./analyze-game";
import { EngineAborted } from "./engine/types";
import { LABEL_LOOK, MoveMark, withoutLabel } from "./labels";
import type { GetEngine } from "./use-game-analysis";
import type { Position } from "./use-position";

const CONFIDENCE = { verified: "Confirmed by a second, deeper search", single: "From one search", limited: "Search ended early, so treat this as approximate", none: "Not evaluated" };
type Props = { game: Game; analysis: GameAnalysis | null; position: Position };

/** The move on the board in one glance: which one, how good, and what it did. The height is fixed so stepping never moves the page. */
export function Verdict({ game, analysis, position, running }: Props & { running: boolean }) {
  const { ply, line } = position;
  const move = game.moves[ply - 1];
  const a = analysis?.assessments[ply - 1];
  if (line) return <SideLine position={position} />;
  const label = a?.label;
  return (
    <section aria-label="The move played" aria-live="polite" className="flex min-h-19 items-start gap-3">
      {label && (
        <button type="button" onClick={position.replay} title="Play the badge again" aria-label={`Play the ${LABEL_TEXT[label].name} badge again`} className="-m-1 shrink-0 rounded-full p-1">
          <MoveMark label={label} className="size-9" />
        </button>
      )}
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-baseline gap-x-2 text-lg">
          <span className="figures">{move ? `${move.moveNumber}${move.side === "w" ? "." : "..."} ${move.san}` : "Starting position"}</span>
          {label && <span className={cn("text-base", LABEL_LOOK[label].tone)}>{LABEL_TEXT[label].name}</span>}
        </h2>
        <p className={cn("line-clamp-2", !a && "text-soft")}>
          {!move ? "Step forward to replay the game, with the arrow keys or the buttons under the board." : a ? withoutLabel(explainMove(move, position.mainFens[ply - 1], a).headline, label) : running ? "This move gets its badge when the analysis is finished." : `Analyze the game to see how ${move.san} compares with the alternatives.`}
        </p>
      </div>
    </section>
  );
}

function SideLine({ position }: { position: Position }) {
  const line = position.line!;
  const sans = lineToSan(position.mainFens[line.fromPly], line.moves);
  return (
    <div role="status" className="min-h-19 border-l-2 border-emerald pl-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 basis-48 text-sm font-medium">You are exploring a side line. The recorded game is unchanged.</p>
        <Button size="sm" onClick={position.exitLine}>
          <Undo2 aria-hidden /> Back to the game
        </Button>
      </div>
      <p className="figures mt-1 flex flex-wrap gap-x-1">
        {sans.map((san, i) => (
          <button key={i} type="button" onClick={() => position.openLine(line.fromPly, line.moves, i + 1)} className={cn("rounded-sm px-1 hover:bg-raised", i + 1 === line.index && "bg-ink text-canvas hover:bg-ink")}>
            {san}
          </button>
        ))}
      </p>
    </div>
  );
}

/** What could have happened instead. It looks back from the position before the move, never at what to play next. */
export function MoveInsight({ game, analysis, position, onRetry }: Props & { onRetry: () => void }) {
  const { ply, line } = position;
  const move = game.moves[ply - 1];
  const a = analysis?.assessments[ply - 1];
  if (line || !move || !a) return null;
  const e = explainMove(move, position.mainFens[ply - 1], a);
  const better = e.better && (() => position.openLine(ply - 1, e.better!.line));
  const also = [a.missedOpportunity && "missed opportunity", a.missedMate && "missed forced mate"].filter(Boolean).join(", ");
  return (
    <section aria-label="Why" className="space-y-3">
      {(isError(a) || a.missedOpportunity) && (
        <div className="flex flex-wrap gap-2">
          {better && <Button onClick={better}>Show better move</Button>}
          <Button onClick={onRetry} title="Play the game on from before this move">
            <Swords aria-hidden /> Try a different move
          </Button>
          <Button asChild>
            <Link href={`/training/retry?game=${encodeURIComponent(game.id)}&ply=${ply}`}>
              <RotateCcw aria-hidden /> Try again
            </Link>
          </Button>
        </div>
      )}
      {e.points.length > 0 && (
        <ul className="space-y-1">
          {e.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {better && <LineRow title={`Better move here, instead of ${move.san}`} text={e.better!.text} action={`Show ${e.better!.san} on the board`} onOpen={better} />}
      {e.reply && a.loss! > 0.05 && <LineRow title="What it allowed" text={e.reply.text} action={`Show the reply ${e.reply.san} on the board`} onOpen={() => position.openLine(ply - 1, e.reply!.line, 2)} />}
      <p className="text-sm text-soft">
        {also && `Also a ${also}. `}
        {CONFIDENCE[a.confidence]}
        {a.best && `, depth ${a.best.depth}`}.
      </p>
    </section>
  );
}

function LineRow({ title, text, action, onOpen }: { title: string; text: string; action: string; onOpen: () => void }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-soft">{title}</h3>
      <button type="button" onClick={onOpen} className="figures mt-0.5 text-left underline decoration-line-strong underline-offset-4 hover:decoration-emerald">
        {text}
        <span className="sr-only">. {action}</span>
      </button>
    </div>
  );
}

/** What to play from the position on the board now. Always about the side to move, never about the move just played. */
export function NextMove({ game, evaluated: stored, position, getEngine, busy }: { game: Game; evaluated?: PositionEval; position: Position; getEngine: GetEngine; busy: boolean }) {
  const { fen, line, ply, history } = position;
  const key = history.join(" ");
  const [live, setLive] = useState<{ key: string; lines: EngineLine[]; depth: number; done: boolean } | null>(null);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [key]);

  const terminal = terminalOf(fen);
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
                  className="figures relative truncate text-left hover:text-emerald"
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
