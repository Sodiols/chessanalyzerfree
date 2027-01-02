import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { EngineAborted } from "@/features/analysis/engine/types";
import { useEngine } from "@/features/analysis/use-game-analysis";
import { loadBook } from "@/features/openings/book";
import { messageOf } from "@/lib/utils";
import { CATEGORIES, generate, USES_ENGINE, type Category, type Generated } from "../generator/generate";

export function GenerateDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (result: Generated) => void }) {
  const [category, setCategory] = useState<Category>("endgame");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const engine = useEngine();
  useEffect(() => () => controller.current?.abort(), []);

  const close = () => {
    controller.current?.abort();
    setBusy(false);
    setError("");
    onClose();
  };
  const run = async () => {
    const own = (controller.current = new AbortController());
    setBusy(true);
    setError("");
    try {
      const result = await generate(category, { inBook: (await loadBook()).has, engine, signal: own.signal });
      if (!own.signal.aborted) onDone(result);
    } catch (e) {
      if (!own.signal.aborted && !(e instanceof EngineAborted)) setError(messageOf(e));
    } finally {
      if (!own.signal.aborted) setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()} title="Generate a position" description="It replaces the board. Undo brings your position back." className="sheet max-w-md">
      <Select label="Kind of position" value={category} disabled={busy} onChange={(e) => setCategory(e.target.value as Category)}>
        {Object.entries(CATEGORIES).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </Select>
      <p className="mt-2 min-h-10 text-sm text-soft" role="status">
        {busy ? (USES_ENGINE.includes(category) ? "The engine is at work. This can take a few seconds." : "Looking for a position.") : category === "mate" ? "Every puzzle is solved by Stockfish before you see it." : ""}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-sm text-blunder">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <Button variant="primary" disabled={busy} onClick={() => void run()} className="h-11 flex-1">
          Generate
        </Button>
        <Button onClick={close} className="h-11">
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}
