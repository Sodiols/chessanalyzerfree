"use client";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveSoundSettings, useSoundSettings } from "./settings";

export function MuteButton({ className }: { className?: string }) {
  const settings = useSoundSettings();
  const label = settings.on ? "Mute sounds" : "Turn sounds on";
  return (
    <Button aria-label={label} title={label} onClick={() => saveSoundSettings({ ...settings, on: !settings.on })} className={className}>
      {settings.on ? <Volume2 aria-hidden /> : <VolumeX aria-hidden className="text-soft" />}
    </Button>
  );
}
