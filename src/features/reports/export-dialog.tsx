"use client";
import { Download, FileText, Printer } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Select } from "@/components/ui/form";
import type { Game } from "@/domain/game";
import type { GameAnalysis } from "@/features/analysis/analyze-game";
import { download } from "@/lib/utils";
import { KEEP_ALL, toJson, toPgn, type Redaction } from "./snapshot";

export function RedactionFields({ value, onChange }: { value: Redaction; onChange: (value: Redaction) => void }) {
  const fields: [keyof Redaction, string, string?][] = [
    ["names", "Player names and ratings"],
    ["comments", "Comments and side variations", "Text written by you or included in the original PGN"],
    ["clocks", "Clock times"],
    ["date", "Date played"],
    ["link", "Link to the original game", "The original page shows who played"],
  ];
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">Include</legend>
      {fields.map(([key, label, hint]) => (
        <Checkbox key={key} label={label} hint={hint} checked={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.checked })} />
      ))}
    </fieldset>
  );
}

const fileName = (game: Game, keep: Redaction, ext: string) =>
  `${keep.names ? `${game.white.name}-${game.black.name}` : "game"}${keep.date && game.playedAt ? `-${game.playedAt.slice(0, 10)}` : ""}`.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) + ext;

/** Files are made on this device. The preview is exactly what gets saved. */
export function ExportButtons({ game, analysis, opening }: { game: Game; analysis: GameAnalysis | null; opening: { eco: string; name: string } | null }) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<"pgn" | "json">("pgn");
  const [keep, setKeep] = useState(KEEP_ALL);
  const content = useMemo(() => (!open ? "" : format === "pgn" ? toPgn(game, analysis, keep) : toJson(game, analysis, opening, keep)), [open, format, game, analysis, opening, keep]);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Download aria-hidden /> Export
      </Button>
      <Button onClick={() => window.print()}>
        <Printer aria-hidden /> Print
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Export this game" description="The file is created on this device and is not uploaded." className="max-w-2xl">
        <div className="grid gap-5 sm:grid-cols-[1fr_1.3fr]">
          <div className="space-y-4">
            <Select label="Format" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
              <option value="pgn">Annotated PGN</option>
              <option value="json">JSON report</option>
            </Select>
            <RedactionFields value={keep} onChange={setKeep} />
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-sm font-medium" id="export-preview">
              Preview
            </p>
            <pre tabIndex={0} aria-labelledby="export-preview" className="h-72 overflow-auto rounded-md border border-line bg-canvas p-3 text-xs whitespace-pre-wrap">
              {content.slice(0, 20_000)}
            </pre>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => download(fileName(game, keep, `.${format}`), content, format === "pgn" ? "application/x-chess-pgn" : "application/json")}>
            <Download aria-hidden /> Save file
          </Button>
          <Button onClick={() => download(fileName(game, KEEP_ALL, "-original.pgn"), `${game.pgn}\n`, "application/x-chess-pgn")}>
            <FileText aria-hidden /> Save original PGN
          </Button>
        </div>
      </Dialog>
    </>
  );
}
