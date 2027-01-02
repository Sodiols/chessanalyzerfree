import { Check, Copy } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { readFen, type Draft } from "../editor/draft";
import { checkFen } from "../validation/check";

/** Always shows the position on the board. Other text in it can be loaded, and only if all of it holds. */
export function FenField({ fen, valid, onLoad }: { fen: string; valid: boolean; onLoad?: (draft: Draft) => void }) {
  const id = useId();
  const [typed, setTyped] = useState<{ over: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  // Text that was typed over another position is out of date once the board changes.
  const text = typed?.over === fen ? typed.text : fen;
  const changed = text !== fen;
  const load = () => {
    const read = checkFen(readFen(text));
    if ("error" in read) return setError(read.error);
    setTyped(null);
    setError("");
    onLoad?.(read.draft);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(fen);
      setCopied(fen);
    } catch {
      setError("This browser did not allow copying. Select the text and copy it yourself.");
    }
  };
  const shownError = changed || typed?.over === fen ? error : "";
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) load();
      }}
    >
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        Position as FEN
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={text}
          readOnly={!onLoad}
          onChange={(e) => (setTyped({ over: fen, text: e.target.value }), setError(""))}
          onFocus={(e) => e.target.select()}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={!!shownError || undefined}
          aria-describedby={shownError ? `${id}-e` : undefined}
          className="figures h-11 w-full min-w-0 rounded-md border border-line-strong bg-canvas px-3 text-sm aria-invalid:border-blunder lg:h-10"
        />
        {changed && onLoad ? (
          <Button type="submit" className="h-11 lg:h-10">
            Load
          </Button>
        ) : (
          <Button onClick={copy} disabled={!valid} title={valid ? undefined : "A position can be copied once it is legal"} className="h-11 lg:h-10">
            {copied === fen ? <Check aria-hidden /> : <Copy aria-hidden />} {copied === fen ? "Copied" : "Copy"}
          </Button>
        )}
      </div>
      {shownError && (
        <p id={`${id}-e`} role="alert" className="mt-1 text-sm text-blunder">
          {shownError} {changed && "The board was not changed."}
        </p>
      )}
    </form>
  );
}
