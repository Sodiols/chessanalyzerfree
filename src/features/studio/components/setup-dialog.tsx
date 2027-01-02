import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { turnOf, type Side } from "@/domain/game";
import { LEVELS, saveLevel, savedLevel, type LevelId } from "../engine/levels";
import { Segments } from "./segments";

/** Mounted for each opening, so it always starts from the last level. */
export function SetupDialog({ fen, onClose, onStart, onBoth }: { fen: string; onClose: () => void; onStart: (player: Side, level: LevelId) => void; /** Offered when the person has not chosen an opponent yet. */ onBoth?: () => void }) {
  const turn = turnOf(fen);
  const [color, setColor] = useState<Side | "random">(turn);
  const [level, setLevel] = useState<LevelId>(savedLevel);
  const start = () => {
    saveLevel(level);
    onStart(color === "random" ? (Math.random() < 0.5 ? "w" : "b") : color, level);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Play the computer" description={`${turn === "w" ? "White" : "Black"} moves first here.`} className="sheet max-w-md">
      <div className="space-y-5">
        <Segments label="You play" value={color} options={[["w", "White"], ["b", "Black"], ["random", "Random"]]} onChange={setColor} />
        <Select label="Strength" value={level} onChange={(e) => setLevel(Number(e.target.value) as LevelId)}>
          {LEVELS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
        <p className="text-sm text-soft">Evaluations and best moves stay hidden until you ask for them. The engine runs on your device.</p>
        <div className="grid gap-2">
          <Button variant="primary" className="h-11" onClick={start}>
            Start playing
          </Button>
          {onBoth && (
            <Button className="h-11" onClick={onBoth}>
              Play both sides instead
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
