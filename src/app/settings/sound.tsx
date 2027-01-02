"use client";
import { Play } from "lucide-react";
import { useId, useState } from "react";
import { SettingsSection } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/form";
import { Notice } from "@/components/ui/state";
import { sounds, SOUNDS, type SoundId } from "@/features/sound/manager";
import { CATEGORIES, DEFAULTS, saveSoundSettings, useSoundSettings, type Category } from "@/features/sound/settings";

const GROUP: Record<Category, { name: string; hint: string; sample: SoundId }> = {
  board: { name: "Chess pieces", hint: "Recorded on a real wooden board", sample: "move" },
  marks: { name: "Move classifications", hint: "In time with the badge on the board", sample: "brilliant" },
  results: { name: "Game results", hint: "At the end, from your side", sample: "victory" },
  training: { name: "Training", hint: "Only after you have played a move", sample: "solved" },
};
const NAME: Record<SoundId, string> = {
  move: "Move", capture: "Capture", castle: "Castling", check: "Check", mate: "Checkmate", enPassant: "En passant", promote: "Promotion", illegal: "Illegal move", putBack: "Putting it back", start: "Game start", pickUp: "Picking up a piece", takeOff: "Taking a piece off",
  book: "Book", brilliant: "Brilliant", great: "Great", best: "Best", excellent: "Excellent", good: "Good (silent in games)", inaccuracy: "Inaccuracy", mistake: "Mistake", blunder: "Blunder", missed: "Missed opportunity",
  victory: "Victory", defeat: "Defeat", draw: "Draw", stalemate: "Stalemate", resignation: "Resignation", timeout: "Timeout", complete: "Game completed",
  correct: "Right move", incorrect: "Wrong move", solved: "Exercise solved", session: "Session finished", hint: "Hint", retry: "Mistake corrected",
};

export function Sound() {
  const settings = useSoundSettings();
  const [failed, setFailed] = useState(false);
  const listen = (id: SoundId) => void sounds.preview(id).then((ok) => setFailed(!ok));
  return (
    <SettingsSection title="Sound" intro="Pieces sound like wood on wood. Notes for move quality and results are off until you turn them on. Everything is kept on this device.">
      <div className="max-w-xl">
        {failed && (
          <Notice tone="error" className="mb-4">
            This sound could not be played. Check that an audio device is connected and that you are online, then try again.
          </Notice>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <Checkbox label="Play sounds" checked={settings.on} onChange={(e) => saveSoundSettings({ ...settings, on: e.target.checked })} />
          <Volume label="Master volume" value={settings.volume} disabled={!settings.on} onChange={(volume) => saveSoundSettings({ ...settings, volume })} />
        </div>
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {CATEGORIES.map((c) => {
            const { name, hint, sample } = GROUP[c];
            const channel = settings[c];
            const silent = !settings.on || !channel.on;
            return (
              <li key={c} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
                  <Checkbox label={name} hint={hint} checked={channel.on} disabled={!settings.on} onChange={(e) => saveSoundSettings({ ...settings, [c]: { ...channel, on: e.target.checked } })} />
                  <div className="flex items-center gap-3">
                    <Volume label={`${name} volume`} value={channel.volume} disabled={silent} onChange={(volume) => saveSoundSettings({ ...settings, [c]: { ...channel, volume } })} />
                    <Button size="icon" className="size-9" disabled={silent} aria-label={`Preview ${name.toLowerCase()}`} title={`Preview: ${NAME[sample]}`} onClick={() => listen(sample)}>
                      <Play aria-hidden />
                    </Button>
                  </div>
                </div>
                <details className="mt-1 pl-7">
                  <summary className="w-fit text-sm text-soft hover:text-ink">Hear each one</summary>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(Object.keys(SOUNDS) as SoundId[]).filter((id) => SOUNDS[id].category === c).map((id) => (
                      <Button key={id} size="sm" disabled={silent} onClick={() => listen(id)}>
                        {NAME[id]}
                      </Button>
                    ))}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
        <Button variant="quiet" className="mt-3 -ml-4" onClick={() => saveSoundSettings(DEFAULTS)}>
          Restore defaults
        </Button>
      </div>
    </SettingsSection>
  );
}

function Volume({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (value: number) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input id={id} type="range" min={0} max={100} step={5} value={value} disabled={disabled} aria-valuetext={`${value} percent`} onChange={(e) => onChange(Number(e.target.value))} className="h-9 w-36 cursor-pointer accent-emerald disabled:cursor-default disabled:opacity-45" />
      <span className="figures w-10 text-right text-sm text-soft">{value}%</span>
    </div>
  );
}
