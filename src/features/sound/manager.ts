import catalogue from "@/config/sounds.json";
import { CATEGORIES, onSoundSettings, soundSettings, type Category, type SoundSettings } from "./settings";

export type SoundId = keyof typeof catalogue.sounds;
type Entry = { category: Category; ms: number; /** From the start of the file to the moment that has to meet the picture. */ impact: number; /** Lifts a sound above its category. */ gain?: number };
export const SOUNDS = catalogue.sounds as Record<SoundId, Entry>;
/** `at` is when the impact should be heard, in milliseconds from now. */
export type Cue = { sound: SoundId; at: number; /** Starts at the impact when there is no movement to lead up to it. */ short?: boolean };

const FADE = 0.012;
/** Equal steps on a slider should sound like equal steps. */
const loudness = (percent: number) => (percent / 100) ** 1.5;
export const gains = (s: SoundSettings) => ({ master: s.on ? loudness(s.volume) : 0, ...(Object.fromEntries(CATEGORIES.map((c) => [c, s[c].on ? loudness(s[c].volume) : 0])) as Record<Category, number>) });

type Graph = { context: AudioContext; master: GainNode; channels: Record<Category, GainNode> };
type Voice = { source: AudioBufferSourceNode; gain: GainNode; startsAt: number };

/**
 * The only thing that touches Web Audio. One context for the whole visit, created by the first click, tap or key.
 * Every failure ends in silence: sound never delays the board and never throws into it.
 */
class SoundManager {
  private buffers = new Map<SoundId, Promise<AudioBuffer | null>>();
  private ready = new Map<SoundId, AudioBuffer>();
  private graph: Graph | null = null;
  private voices = new Set<Voice>();
  private listening = false;
  private broken = false;
  private wanted = new Set<SoundId>();
  /** Set when a person opens a game, so the board that appears next can greet them. A reload leaves it off. */
  opening = false;

  /** Each screen names the categories or sounds it may need. Nothing is downloaded while sound is off. */
  prepare = (...names: (Category | SoundId)[]) => {
    for (const id of Object.keys(SOUNDS) as SoundId[]) if (names.includes(id) || names.includes(SOUNDS[id].category)) this.wanted.add(id);
    if (!this.listening) {
      this.listening = true;
      for (const type of ["pointerdown", "touchend", "keydown"]) window.addEventListener(type, this.unlock, { capture: true, passive: true });
      document.addEventListener("visibilitychange", this.onVisibility);
      window.addEventListener("pagehide", this.release);
      onSoundSettings(this.applySettings);
    }
    if (soundSettings().on) for (const id of this.wanted) if (soundSettings()[SOUNDS[id].category].on) void this.load(id);
  };

  /** Decoding needs no permission to play, so sounds are ready before the first click. */
  private load(id: SoundId): Promise<AudioBuffer | null> {
    let pending = this.buffers.get(id);
    if (!pending) {
      pending = fetch(`${catalogue.directory}/${id}.flac`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(data))
        .then((buffer) => {
          this.ready.set(id, buffer);
          return buffer;
        })
        .catch(() => {
          // Offline, or a browser without FLAC. The next request tries again.
          this.buffers.delete(id);
          return null;
        });
      this.buffers.set(id, pending);
    }
    return pending;
  }

  private unlock = () => {
    if (!soundSettings().on) return;
    const graph = this.connect();
    // iOS reports "interrupted" after a call, which TypeScript does not know.
    if (graph && graph.context.state !== "running") void graph.context.resume().catch(() => {});
  };

  private connect(): Graph | null {
    if (this.graph || this.broken) return this.graph;
    try {
      // Plays along with music from another app, and follows the phone's silent switch.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "ambient";
      const context = new AudioContext({ latencyHint: "interactive" });
      const master = context.createGain();
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -4;
      limiter.knee.value = 3;
      limiter.ratio.value = 16;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.09;
      master.connect(limiter).connect(context.destination);
      const channels = Object.fromEntries(CATEGORIES.map((c) => [c, context.createGain()])) as Record<Category, GainNode>;
      for (const c of CATEGORIES) channels[c].connect(master);
      this.graph = { context, master, channels };
      const level = gains(soundSettings());
      master.gain.value = level.master;
      for (const c of CATEGORIES) channels[c].gain.value = level[c];
      return this.graph;
    } catch {
      this.broken = true;
      return null;
    }
  }

  private applySettings = () => {
    const settings = soundSettings();
    if (!settings.on) this.cancel();
    else this.prepare();
    if (!this.graph) return;
    const { context, master, channels } = this.graph;
    const level = gains(settings);
    master.gain.setTargetAtTime(level.master, context.currentTime, 0.015);
    for (const c of CATEGORIES) channels[c].gain.setTargetAtTime(level[c], context.currentTime, 0.015);
  };

  /**
   * Plays a plan and drops whatever was still sounding or waiting from the one before.
   * The context clock places each sound, so a busy main thread cannot pull it away from the picture.
   */
  play = (cues: Cue[]) => {
    this.cancel();
    const settings = soundSettings();
    if (!settings.on || !cues.length || document.hidden) return;
    const graph = this.connect();
    if (!graph) return;
    const { context } = graph;
    const now = context.currentTime;
    const lag = Math.min(0.12, (context.baseLatency || 0) + (context.outputLatency || 0));
    for (const cue of cues) {
      const { category, impact } = SOUNDS[cue.sound];
      if (!settings[category].on) continue;
      const buffer = this.ready.get(cue.sound);
      if (!buffer) {
        // Too late for this move. It will be there for the next one.
        void this.load(cue.sound);
        continue;
      }
      const lead = cue.short ? 0 : impact / 1000;
      const wanted = now + cue.at / 1000 - lag - lead;
      const late = Math.max(0, now - wanted);
      this.start(graph, cue.sound, buffer, Math.max(now, wanted), (cue.short ? impact / 1000 - 0.002 : 0) + (lead ? late : 0));
    }
  };

  /** For the preview buttons: loads first when needed, then plays whatever the category switch says. */
  preview = async (id: SoundId) => {
    this.unlock();
    if (await this.load(id)) this.play([{ sound: id, at: 0 }]);
    return this.ready.has(id) && this.available;
  };

  private start({ context, channels }: Graph, id: SoundId, buffer: AudioBuffer, when: number, offset: number) {
    try {
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      gain.gain.value = SOUNDS[id].gain ?? 1;
      // Two moves on a real board never sound exactly the same.
      if (SOUNDS[id].category === "board") {
        source.playbackRate.value = 0.975 + Math.random() * 0.05;
        gain.gain.value = 0.9 + Math.random() * 0.1;
      }
      source.connect(gain).connect(channels[SOUNDS[id].category]);
      const voice: Voice = { source, gain, startsAt: when };
      this.voices.add(voice);
      source.onended = () => {
        this.voices.delete(voice);
        gain.disconnect();
      };
      source.start(when, Math.max(0, offset));
    } catch {
      // A context that is closing refuses new nodes.
    }
  }

  /** Ends everything within a few milliseconds, without a click. */
  cancel = () => {
    if (!this.graph) return;
    const now = this.graph.context.currentTime;
    for (const { source, gain, startsAt } of this.voices) {
      if (startsAt > now) source.stop();
      else {
        gain.gain.setTargetAtTime(0, now, FADE / 3);
        source.stop(now + FADE);
      }
    }
    this.voices.clear();
  };

  private onVisibility = () => {
    if (!this.graph) return;
    if (document.hidden) {
      this.cancel();
      void this.graph.context.suspend().catch(() => {});
    } else void this.graph.context.resume().catch(() => {});
  };

  /** Gives the audio device back. A page restored from the back-forward cache builds a new graph on the next click. */
  private release = () => {
    this.cancel();
    void this.graph?.context.close().catch(() => {});
    this.graph = null;
  };

  /** False when this browser refused to open an audio device. */
  get available() {
    return !this.broken;
  }
}

export const sounds = new SoundManager();
