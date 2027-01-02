import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ARRIVE, FLIGHT_MS, PIECE_MS, TOUCH_MS } from "@/components/flight";
import { positionsOf } from "@/domain/game";
import { LABELS } from "@/domain/scoring";
import { SOUNDS, type SoundId } from "@/features/sound/manager";
import { markSound, pieceSound, plan, praiseOnce, resultSound } from "@/features/sound/plan";
import { DEFAULTS } from "@/features/sound/settings";
import catalogue from "@/config/sounds.json";
import { FOOLS_MATE } from "../fixtures/games";
import { labelled } from "../fixtures/labels";
import { load } from "../helpers";

const pieces = (game: { startFen: string; moves: { uci: string }[] }) => {
  const fens = positionsOf(game.startFen, game.moves as never);
  return game.moves.map((m, i) => pieceSound(fens[i], m.uci));
};

describe("one physical sound per move", () => {
  it("picks the most telling one", async () => {
    expect(pieces(labelled("labels").game)).toEqual(["move", "move", "move", "move", "move", "move", "capture", "capture", "capture", "move", "castle", "move", "move", "move", "capture", "castle"]);
    expect(pieces(labelled("special").game)).toEqual(["move", "enPassant", "move", "promote"]);
    expect(pieces(labelled("corners").game).slice(0, 2)).toEqual(["check", "move"]);
    expect(pieces(await load(FOOLS_MATE)).at(-1)).toBe("mate");
    expect(pieceSound("8/8/8/8/8/8/8/K1k5 w - - 0 1", "a1a5")).toBeNull();
  });
});

describe("the plan for a move", () => {
  const base = { piece: "move" as SoundId, landed: false, still: false };
  it("puts the quality after the piece, on the landing of the badge", () => {
    expect(plan({ ...base, label: "brilliant" })).toEqual([{ sound: "move", at: TOUCH_MS }, { sound: "brilliant", at: PIECE_MS + FLIGHT_MS * ARRIVE }]);
    for (const label of LABELS) {
      const cues = plan({ ...base, label });
      expect(cues.length, label).toBe(label === "forced" || label === "good" ? 1 : 2);
      expect(cues.slice(1).every((c) => c.at >= PIECE_MS), label).toBe(true);
    }
  });
  it("does not wait for a piece that was dropped, and skips the flight without motion", () => {
    expect(plan({ ...base, label: "good", landed: true })[0].at).toBe(0);
    expect(plan({ ...base, label: "brilliant", still: true })[1]).toMatchObject({ sound: "brilliant", short: true });
  });
  it("lets mate speak alone and gives a result the last word", () => {
    const mate = plan({ ...base, piece: "mate", label: "best", result: "victory" });
    expect(mate.map((c) => c.sound)).toEqual(["mate", "victory"]);
    expect(mate[1].at - mate[0].at).toBeGreaterThan(1000);
    const end = plan({ ...base, label: "brilliant", result: "resignation" });
    expect(end.map((c) => c.sound)).toEqual(["move", "brilliant", "resignation"]);
    expect(end[2].at - end[1].at).toBeGreaterThan(600);
  });
  it("leaves an ordinary good move to the piece alone", () => {
    for (const piece of ["move", "capture", "check", "castle"] as const) expect(plan({ ...base, piece, label: "good" }), piece).toEqual([{ sound: piece, at: TOUCH_MS }]);
    expect(plan({ ...base, piece: null, label: "good", landed: true })).toEqual([]);
  });
  it("replaces a small error with the missed chance, never a blunder", () => {
    expect(markSound("mistake", true)).toBe("missed");
    expect(markSound("blunder", true)).toBe("blunder");
    expect(markSound(undefined, true)).toBeNull();
  });
});

describe("results", () => {
  const game = { result: "1-0" as const, completion: "finished" as const, termination: undefined as string | undefined };
  const open = { mate: false, stalemate: false };
  it("are heard from the player's side", () => {
    expect(resultSound({ ...game, playerSide: "w" }, open)).toBe("victory");
    expect(resultSound({ ...game, playerSide: "b" }, open)).toBe("defeat");
    expect(resultSound({ ...game, playerSide: "b" }, { ...open, mate: true })).toBe("defeat");
  });
  it("stay neutral without a known side", () => {
    expect(resultSound(game, open)).toBe("complete");
    expect(resultSound(game, { ...open, mate: true })).toBeNull();
    expect(resultSound({ ...game, termination: "Jonas Pell resigned" }, open)).toBe("resignation");
    expect(resultSound({ ...game, termination: "erik won on time" }, open)).toBe("timeout");
    expect(resultSound({ ...game, termination: "Time forfeit" }, open)).toBe("timeout");
  });
  it("tell draws, stalemates and studies apart", () => {
    expect(resultSound({ ...game, result: "1/2-1/2", playerSide: "w" }, open)).toBe("draw");
    expect(resultSound({ ...game, result: "1/2-1/2" }, { ...open, stalemate: true })).toBe("stalemate");
    expect(resultSound({ ...game, completion: "study" }, open)).toBeNull();
  });
});

it("praises a move once while someone steps back and forth", () => {
  let time = 0;
  const first = praiseOnce(() => time);
  expect(first("7")).toBe(true);
  time = 800;
  expect(first("7")).toBe(false);
  expect(first("8")).toBe(true);
  time = 5700;
  expect(first("7")).toBe(false);
  time = 12000;
  expect(first("7")).toBe(true);
});

describe("the files", () => {
  it("exist for every sound, stay small, and carry the landing where the badge lands", () => {
    const folder = `public${catalogue.directory}`;
    for (const id of Object.keys(SOUNDS)) expect(existsSync(`${folder}/${id}.flac`), id).toBe(true);
    expect(readdirSync(folder)).toHaveLength(Object.keys(SOUNDS).length);
    expect(readdirSync(folder).reduce((n, f) => n + statSync(`${folder}/${f}`).size, 0)).toBeLessThan(900_000);
    expect(SOUNDS.brilliant.impact).toBe(FLIGHT_MS * ARRIVE);
  });
});

describe("the manager", () => {
  let log: string[];
  let contexts: number;
  const listeners: Record<string, (() => void)[]> = {};
  const param = () => ({ value: 1, setTargetAtTime: vi.fn() });
  const node = () => ({ connect: (n: unknown) => n, disconnect: vi.fn(), gain: param() });

  beforeEach(() => {
    vi.resetModules();
    log = [];
    contexts = 0;
    for (const k of Object.keys(listeners)) delete listeners[k];
    const listen = (type: string, f: () => void) => void (listeners[type] ??= []).push(f);
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal("window", { addEventListener: listen, removeEventListener: () => {} });
    vi.stubGlobal("document", { addEventListener: listen, hidden: false });
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("fetch", async (url: string) => ({ ok: true, arrayBuffer: async () => url }));
    vi.stubGlobal("OfflineAudioContext", class { decodeAudioData = async (url: string) => ({ url }); });
    vi.stubGlobal(
      "AudioContext",
      class {
        state = "running";
        currentTime = 10;
        baseLatency = 0.01;
        destination = {};
        constructor() {
          contexts++;
        }
        createGain = node;
        createDynamicsCompressor = () => ({ ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
        createBufferSource = () => {
          const source = { ...node(), buffer: null as null | { url: string }, playbackRate: param(), onended: null, start: (when: number, offset: number) => log.push(`start ${source.buffer!.url.split("/").pop()!.replace(".flac", "")} ${(when - 10).toFixed(3)} ${offset.toFixed(3)}`), stop: () => log.push("stop") };
          return source;
        };
        resume = async () => {};
        suspend = async () => {};
        close = async () => void log.push("close");
      },
    );
  });
  const everything = { ...DEFAULTS, marks: { on: true, volume: 60 } };
  afterEach(() => vi.unstubAllGlobals());
  const settle = () => new Promise((r) => setTimeout(r, 5));

  it("makes one context, places sounds ahead of the output delay, and drops the previous plan", async () => {
    const { sounds } = await import("@/features/sound/manager");
    (await import("@/features/sound/settings")).saveSoundSettings(everything);
    sounds.prepare("board", "marks");
    await settle();
    expect(contexts).toBe(0);
    sounds.play([{ sound: "move", at: 150 }, { sound: "brilliant", at: 502 }]);
    expect(log).toEqual(["start move 0.140 0.000", "start brilliant 0.140 0.000"]);
    sounds.play([{ sound: "capture", at: 0 }]);
    expect(log.slice(2)).toEqual(["stop", "stop", "start capture 0.000 0.000"]);
    expect(contexts).toBe(1);
    listeners.pagehide[0]();
    expect(log.at(-1)).toBe("close");
  });

  it("starts at the impact when there is no flight, and stays quiet when hidden or off", async () => {
    const { sounds } = await import("@/features/sound/manager");
    const { saveSoundSettings } = await import("@/features/sound/settings");
    saveSoundSettings(everything);
    sounds.prepare("board", "marks");
    await settle();
    sounds.play([{ sound: "brilliant", at: 90, short: true }]);
    expect(log).toEqual(["start brilliant 0.080 0.350"]);
    (document as { hidden: boolean }).hidden = true;
    sounds.play([{ sound: "move", at: 0 }]);
    (document as { hidden: boolean }).hidden = false;
    saveSoundSettings({ ...DEFAULTS, on: false });
    sounds.play([{ sound: "move", at: 0 }]);
    saveSoundSettings({ ...DEFAULTS, board: { on: false, volume: 85 } });
    sounds.play([{ sound: "move", at: 0 }]);
    expect(log.filter((l) => l.startsWith("start"))).toHaveLength(1);
  });

  it("survives a missing audio device and missing files", async () => {
    vi.stubGlobal("AudioContext", class { constructor() { throw new Error("no device"); } });
    const { sounds } = await import("@/features/sound/manager");
    sounds.prepare("board");
    await settle();
    expect(() => sounds.play([{ sound: "move", at: 0 }])).not.toThrow();
    expect(await sounds.preview("move")).toBe(false);
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 404 }));
    expect(await sounds.preview("draw")).toBe(false);
  });

  it("falls back to the defaults when the stored settings are damaged", async () => {
    localStorage.setItem("plytrace:sound:2", '{"on":true,"volume":900}');
    const { soundSettings } = await import("@/features/sound/settings");
    expect(soundSettings()).toEqual(DEFAULTS);
    expect(DEFAULTS).toMatchObject({ on: true, volume: 65, board: { on: true, volume: 85 }, marks: { on: false, volume: 60 }, results: { on: false, volume: 70 }, training: { volume: 65 } });
  });
});

it("no sound file is referenced outside the catalogue", () => {
  expect(readFileSync("src/features/sound/manager.ts", "utf8")).not.toMatch(/https?:/);
});
