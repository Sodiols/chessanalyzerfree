"use client";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { turnOf, type Game, type Side } from "@/domain/game";
import { LabelName } from "@/features/analysis/labels";
import { Segments } from "@/features/studio/components/segments";
import { draftOf } from "@/features/studio/editor/draft";
import { LEVELS, saveLevel, savedLevel, type LevelId } from "@/features/studio/engine/levels";
import type { LocalStore } from "@/features/storage/store";
import { messageOf } from "@/lib/utils";
import { GOAL, KINDS } from "./challenges";
import { createContinuation, type Back, type Branch, type Continuation, type Mode } from "./record";

const MiniBoard = dynamic(() => import("@/features/studio/components/mini-board"), { ssr: false, loading: () => <div className="aspect-square w-full rounded-sm bg-square-dark/40" /> });
const SIDE = { w: "White", b: "Black" } as const;
type PlayAs = Side | "own" | "random";

/** Says where play begins and who plays what. Opening and closing it changes nothing. */
export function ContinueDialog({ game, branch, after, evaluation, challenge, back, store, onClose }: { game: Game; branch: Branch; /** The recorded move that led here. */ after?: NonNullable<Branch["replaced"]>; /** What the analysis says about the start, in words. */ evaluation?: string; challenge?: Continuation["challenge"]; back: Back; store: LocalStore; onClose: () => void }) {
  const router = useRouter();
  const turn = turnOf(branch.fen);
  const [opponent, setOpponent] = useState<"engine" | "both">("engine");
  const [playAs, setPlayAs] = useState<PlayAs>(branch.kind === "retry" ? turn : game.playerSide ? "own" : turn);
  const [mode, setMode] = useState<Exclude<Mode, "free">>("real");
  const [level, setLevel] = useState<LevelId>(savedLevel);
  const [error, setError] = useState("");
  const number = Number(branch.fen.split(" ")[5]);
  const own = game.playerSide;
  const view: Side = playAs === "own" ? own! : playAs === "random" ? turn : playAs;

  const start = async () => {
    const side: Side = playAs === "random" ? (Math.random() < 0.5 ? "w" : "b") : playAs === "own" ? own! : playAs;
    saveLevel(level);
    const record = createContinuation(game, branch, opponent === "both" ? { mode: "free", player: null, level } : { mode, player: side, level }, back, opponent === "engine" ? challenge : undefined);
    try {
      await store.put("continuations", record);
    } catch (e) {
      return setError(messageOf(e));
    }
    router.push(`/continue?id=${record.id}`);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={branch.kind === "retry" ? "Try a different move" : "Continue from here"} className="sheet max-w-xl">
      <div className="grid grid-cols-[6.5rem_1fr] gap-4 sm:grid-cols-[11rem_1fr] sm:gap-5">
        <div>
          <MiniBoard pieces={draftOf(branch.fen).pieces} orientation={opponent === "both" ? back.side : view} label={`Position before move ${number} of ${SIDE[turn]}`} />
        </div>
        <div className="min-w-0 space-y-1">
          {challenge && <p className="text-lg font-semibold">{KINDS[challenge.kind].text}</p>}
          <p className="font-medium break-words">
            {game.white.name} – {game.black.name}
            {game.result !== "*" && <span className="figures text-soft"> {game.result}</span>}
          </p>
          <p>
            Move {number}, {SIDE[turn]} to move
          </p>
          {branch.replaced && (
            <p className="flex flex-wrap items-center gap-x-2">
              In the game: {branch.replaced.san} {branch.replaced.label && <LabelName label={branch.replaced.label} />}
            </p>
          )}
          {after && (
            <p className="flex flex-wrap items-center gap-x-2">
              After {after.san} {after.label && <LabelName label={after.label} />}
            </p>
          )}
          {challenge ? <p className="text-soft">{GOAL[KINDS[challenge.kind].goal]}</p> : evaluation && <p className="text-soft">{evaluation}</p>}
        </div>
      </div>
      <div className="mt-5 space-y-5">
        {!challenge && <Segments label="Opponent" value={opponent} options={[["engine", "Stockfish"], ["both", "I play both sides"]]} onChange={setOpponent} />}
        {opponent === "engine" ? (
          <>
            <Segments label="You play" value={playAs} options={[["w", "White"], ["b", "Black"], ...(own ? ([["own", "As played"]] as const) : []), ["random", "Random"]]} onChange={setPlayAs} />
            <div className="grid gap-5 sm:grid-cols-[1fr_11rem]">
              <div>
                <Segments label="Help" value={mode} options={[["real", "Real game"], ["assisted", "Assisted"]]} onChange={setMode} />
                <p className="mt-2 text-sm text-soft">{mode === "real" ? "No evaluation, no hints, no verdicts and nothing to take back until the game is over." : "Hints, evaluation, verdicts and take-backs when you ask for them. The result says that you used them."}</p>
              </div>
              <Select label="Difficulty" value={level} onChange={(e) => setLevel(Number(e.target.value) as LevelId)}>
                {LEVELS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </div>
          </>
        ) : (
          <p className="text-soft">Play any legal move for either side, keep several lines next to each other, and turn the engine on when you want it.</p>
        )}
        {error && (
          <p role="alert" className="text-sm text-blunder">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button variant="primary" className="h-11 flex-1" onClick={() => void start()}>
            Start playing
          </Button>
          <Button className="h-11" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
