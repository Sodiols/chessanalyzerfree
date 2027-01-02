// Makes every sound in Plytrace. The pieces are recordings of a real wooden board (data/sounds, CC0). The optional sounds for
// move quality, results and training are synthesized: wooden bars, paper and moving air.
// Writes public/sounds/v2/*.flac and src/config/sounds.json. Needs ffmpeg. Run with `npm run sounds:build`.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { ARRIVE, FLIGHT_MS, travelled } from "../src/components/flight.ts";

const SR = 44100;
const OUT = "public/sounds/v2";
const TAU = Math.PI * 2;
let seed = 1;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const noise = () => random() * 2 - 1;
const near = (v, spread = 0.03) => v * (1 + noise() * spread);

/** One damped vibration. The attack is as long as the contact, so soft contacts lose their click. */
function mode(out, at, f, decay, gain, contact = 0.0004) {
  const start = Math.round(at * SR);
  const n = Math.min(out.length - start, Math.round(decay * 9 * SR));
  const phase = random() * 0.6;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    out[start + i] += gain * Math.sin(TAU * f * t + phase) * Math.exp(-t / decay) * (1 - Math.exp(-t / contact));
  }
}

/** Noise through a two-pole band filter whose center and width can move. `shape` gives [gain, center, q] at a time. */
function air(out, at, length, shape) {
  const start = Math.round(at * SR);
  const n = Math.min(out.length - start, Math.round(length * SR));
  let low = 0;
  let band = 0;
  for (let i = 0; i < n; i++) {
    const [gain, center, q] = shape(i / SR);
    const f = 2 * Math.sin((Math.PI * Math.min(center, SR / 7)) / SR);
    const high = noise() - low - band / q;
    band += f * high;
    low += f * band;
    out[start + i] += gain * band;
  }
}
const burst = (out, at, center, decay, gain, q = 0.9) => air(out, at, decay * 8, (t) => [gain * Math.exp(-t / decay) * (1 - Math.exp(-t / 0.0002)), center, q]);

/** A weighted, felted piece meeting a wooden board. `weight` lowers and lengthens the board, `hard` adds the crack of the contact. */
function wood(out, at, { gain = 1, weight = 0.4, hard = 0.6 } = {}) {
  const board = 232 - 88 * weight;
  const contact = 0.0011 - 0.0008 * hard;
  [[1, 1, 0.05], [1.57, 0.8, 0.04], [2.26, 0.55, 0.029], [3.13, 0.42, 0.02], [4.4, 0.26, 0.013]].forEach(([r, a, d]) => mode(out, at, near(board * r), d * (0.75 + weight), a * gain * 0.42, contact));
  [[1240, 0.5, 0.013], [1910, 0.42, 0.009], [2840, 0.3, 0.006], [4150, 0.16, 0.0035]].forEach(([f, a, d]) => mode(out, at, near(f * (1.1 - 0.35 * weight), 0.05), d, a * gain * hard * 1.35, contact));
  burst(out, at, 3300 - 900 * weight, 0.0028, gain * hard * 0.85);
  burst(out, at, 420, 0.013, gain * 0.35);
}

/** A tuned wooden bar under a yarn mallet. The same instrument plays every musical sound, so the set stays one family. */
function bar(out, at, f, { gain = 1, decay = 0.32, hard = 0.4 } = {}) {
  const contact = 0.0016 - 0.0011 * hard;
  mode(out, at, f, decay, gain * 0.5, contact);
  mode(out, at, f * 1.0017, decay * 0.8, gain * 0.22, contact);
  // Small speakers cannot reproduce the lowest bars, so those carry an octave as well.
  if (f < 240) mode(out, at, f * 2, decay * 0.6, gain * 0.3, contact);
  mode(out, at, f * 3.96, decay * 0.2, gain * 0.2 * hard, contact);
  mode(out, at, f * 9.7, decay * 0.05, gain * 0.1 * hard, contact);
  burst(out, at, Math.min(900 + f, 1900), 0.004, gain * (0.16 + 0.2 * hard));
  mode(out, at, near(205), 0.03, gain * 0.1, contact);
}

/** The room: a few early reflections off a table and walls, then a short dark tail. */
function room(dry, amount) {
  const out = Float64Array.from(dry);
  let smooth = 0;
  for (const [ms, g] of [[7.3, 0.3], [11.9, 0.24], [18.7, 0.18], [26.3, 0.13], [37.1, 0.09]]) {
    const d = Math.round((ms / 1000) * SR);
    smooth = 0;
    for (let i = d; i < out.length; i++) out[i] += (smooth += 0.35 * (dry[i - d] - smooth)) * g * amount;
  }
  for (const ms of [41.3, 47.9, 55.7, 61.1]) {
    const d = Math.round((ms / 1000) * SR);
    const line = new Float64Array(d);
    let damp = 0;
    for (let i = 0; i < out.length; i++) {
      const back = line[i % d];
      damp += 0.3 * (back - damp);
      line[i % d] = dry[i] + damp * 0.55;
      out[i] += back * 0.045 * amount;
    }
  }
  return out;
}

/** A recording, cut so that it begins with the contact itself. */
const record = (name) => {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-nostdin", "-i", `data/sounds/${name}.mp3`, "-f", "f32le", "-ac", "1", "-ar", String(SR), "-"]);
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const peak = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const start = Math.max(0, all.findIndex((v) => Math.abs(v) > peak * 0.05) - 30);
  return all.subarray(start).map((v) => v / peak);
};
const TAPE = { placement: record("placement"), capture: record("capture"), board: record("board-start") };
/** Plays a recording. A higher speed is a lighter piece, a lower one a heavier piece. `soft` takes the edge off. */
function tape(out, at, name, { gain = 1, speed = 1, soft = 0 } = {}) {
  const source = TAPE[name];
  const start = Math.round(at * SR);
  let smooth = 0;
  for (let i = 0; start + i < out.length; i++) {
    const x = i * speed;
    const k = Math.floor(x);
    if (k + 1 >= source.length) break;
    const v = source[k] + (source[k + 1] - source[k]) * (x - k);
    smooth += (1 - soft) * (v - smooth);
    out[start + i] += gain * smooth;
  }
}

const N = { A2: 110, D3: 146.83, F3: 174.61, G3: 196, A3: 220, Bb3: 233.08, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392, Gs4: 415.3, A4: 440, B4: 493.88, Cs5: 554.37, D5: 587.33, E5: 659.26, Fs5: 739.99, A5: 880, D6: 1174.66 };
const HIT = (FLIGHT_MS * ARRIVE) / 1000;

/**
 * [category, seconds, loudness in dB (loudest 40 ms, or the peak of a recording), seconds from the start to the moment that must meet the picture, draw]
 */
const SOUNDS = {
  // Pieces: short and dry, nothing but wood.
  move: ["board", 0.13, -4, 0, (o) => tape(o, 0, "placement")],
  capture: ["board", 0.24, -2.5, 0, (o) => tape(o, 0, "capture")],
  castle: ["board", 0.26, -4, 0, (o) => (tape(o, 0, "placement"), tape(o, 0.1, "placement", { gain: 0.9, speed: 1.06 }))],
  check: ["board", 0.2, -3, 0, (o) => (tape(o, 0, "placement", { speed: 1.12 }), tape(o, 0.055, "placement", { gain: 0.7, speed: 1.3 }))],
  mate: ["board", 0.4, -2.5, 0, (o) => (tape(o, 0, "capture", { speed: 0.88 }), tape(o, 0.12, "placement", { gain: 0.6, speed: 0.85 }))],
  enPassant: ["board", 0.24, -3, 0, (o) => tape(o, 0, "capture", { speed: 1.07 })],
  promote: ["board", 0.24, -4, 0, (o) => (tape(o, 0, "placement"), tape(o, 0.085, "placement", { gain: 0.85, speed: 1.22 }))],
  illegal: ["board", 0.24, -11, 0, (o) => (tape(o, 0, "placement", { speed: 0.72, soft: 0.8 }), tape(o, 0.075, "placement", { gain: 0.8, speed: 0.66, soft: 0.8 }))],
  putBack: ["board", 0.13, -8, 0, (o) => tape(o, 0, "placement", { speed: 0.97, soft: 0.25 })],
  start: ["board", 0.6, -7, 0, (o) => tape(o, 0, "board")],

  // Results
  victory: ["results", 2.3, -17, 0, (o) => (wood(o, 0, { gain: 0.45, weight: 0.6, hard: 0.3 }), [[0, N.D4], [0.13, N.Fs4], [0.26, N.A4], [0.42, N.D5]].forEach(([t, f]) => bar(o, t, f, { gain: 0.62, decay: 0.42, hard: 0.5 })), [N.D3, N.A3, N.Fs5, N.A5].forEach((f, i) => bar(o, 0.6 + i * 0.012, f, { gain: [0.6, 0.42, 0.42, 0.24][i], decay: 0.7, hard: 0.35 })))],
  defeat: ["results", 2.2, -20, 0, (o) => ([[0, N.F4, 0.5], [0.27, N.D4, 0.5], [0.58, N.Bb3, 0.52]].forEach(([t, f, g]) => bar(o, t, f, { gain: g, decay: 0.6, hard: 0.12 })), bar(o, 0.6, N.G3, { gain: 0.38, decay: 0.75, hard: 0.08 }))],
  draw: ["results", 1.7, -19.5, 0, (o) => [[0, N.D4], [0.012, N.A3], [0.34, N.D4], [0.352, N.A3]].forEach(([t, f]) => bar(o, t, f, { gain: 0.5, decay: 0.45, hard: 0.25 }))],
  stalemate: ["results", 1.5, -20, 0, (o) => ([0, 0.15, 0.3].forEach((t, i) => bar(o, t, N.E4, { gain: 0.55 - i * 0.13, decay: 0.1, hard: 0.3 })), wood(o, 0.48, { gain: 0.35, weight: 0.8, hard: 0.05 }), bar(o, 0.48, N.A3, { gain: 0.35, decay: 0.4, hard: 0.1 }))],
  resignation: ["results", 1.1, -20, 0, (o) => [[0, 1, 0.7], [0.19, 0.5, 0.45], [0.31, 0.33, 0.4], [0.39, 0.23, 0.35], [0.445, 0.16, 0.3], [0.482, 0.11, 0.3], [0.508, 0.07, 0.25]].forEach(([t, g, h]) => wood(o, t, { gain: g, weight: 0.5, hard: h }))],
  timeout: ["results", 1.0, -20.5, 0, (o) => ([0, 0.16, 0.32].forEach((t) => (burst(o, t, 4600, 0.0016, 0.55, 2), mode(o, t, 2350, 0.005, 0.25), wood(o, t, { gain: 0.14, weight: 0.05, hard: 0.5 }))), wood(o, 0.5, { gain: 0.95, weight: 0.5, hard: 0.7 }), burst(o, 0.5, 2600, 0.006, 0.4))],
  complete: ["results", 1.6, -20, 0, (o) => (wood(o, 0, { gain: 0.35, weight: 0.6, hard: 0.25 }), [[0, N.A3], [0.2, N.D4], [0.21, N.G4]].forEach(([t, f]) => bar(o, t, f, { gain: 0.5, decay: 0.5, hard: 0.25 })))],

  // Move quality. Quieter than the piece they follow, except for Brilliant.
  book: ["marks", 0.42, -25, 0, (o) => (air(o, 0, 0.2, (t) => [Math.sin(Math.PI * Math.min(1, t / 0.2)) ** 1.4 * (0.45 + 0.55 * (random() > 0.86 ? 1 : 0.3)), 1700 + 3600 * Math.sin((Math.PI * t) / 0.2), 0.8]), burst(o, 0.176, 760, 0.012, 0.6, 0.8), burst(o, 0.182, 2600, 0.005, 0.2))],
  brilliant: [
    "marks",
    1.45,
    -15.5,
    HIT,
    (o) => {
      // The displaced air. Loudness follows how near the badge is and how fast it moves, pitch follows its speed.
      const speed = (t) => (travelled(Math.min(ARRIVE, t / (FLIGHT_MS / 1000) + 0.004)) - travelled(Math.max(0, t / (FLIGHT_MS / 1000) - 0.004))) / 0.008 / 2.8;
      const near = (t) => 1 / (1 + 4.5 * (1 - travelled(t / (FLIGHT_MS / 1000))));
      const cut = (t) => Math.min(1, Math.max(0, (HIT - 0.004 - t) / 0.012));
      const rise = (t) => Math.min(1, t / 0.05);
      air(o, 0, HIT, (t) => [2.7 * near(t) * speed(t) * cut(t) * rise(t), 240 + 1500 * speed(t) * near(t) ** 0.6, 1.5]);
      air(o, 0, HIT, (t) => [1.4 * near(t) ** 1.6 * speed(t) * cut(t) * rise(t), 1300 + 3800 * speed(t) * near(t), 0.7]);
      // The landing: one dense wooden stop, the press at rest, and a clear open interval that stays behind.
      wood(o, HIT, { gain: 1.5, weight: 0.62, hard: 1 });
      wood(o, HIT + 0.062, { gain: 0.14, weight: 0.3, hard: 0.6 });
      [[N.A4, 0.46, 0.4], [N.E5, 0.4, 0.42], [N.A5, 0.2, 0.36]].forEach(([f, gain, decay], i) => bar(o, HIT + 0.012 + i * 0.03, f, { gain, decay, hard: 0.5 }));
    },
  ],
  great: ["marks", 0.8, -20.5, 0.075, (o) => (bar(o, 0, N.D4, { gain: 0.5, decay: 0.2, hard: 0.5 }), bar(o, 0.075, N.A4, { gain: 0.62, decay: 0.32, hard: 0.55 }))],
  best: ["marks", 0.6, -21.5, 0, (o) => (bar(o, 0, N.D5, { gain: 0.6, decay: 0.22, hard: 0.75 }), wood(o, 0, { gain: 0.16, weight: 0.05, hard: 0.8 }))],
  excellent: ["marks", 0.55, -24, 0, (o) => (bar(o, 0, N.A4, { gain: 0.45, decay: 0.13, hard: 0.35 }), bar(o, 0.072, N.D5, { gain: 0.5, decay: 0.18, hard: 0.35 }))],
  good: ["marks", 0.4, -28, 0, (o) => bar(o, 0, N.A4, { gain: 0.5, decay: 0.12, hard: 0.15 })],
  inaccuracy: ["marks", 0.6, -24, 0, (o) => (bar(o, 0, N.F4, { gain: 0.45, decay: 0.14, hard: 0.15 }), bar(o, 0.11, N.E4, { gain: 0.42, decay: 0.2, hard: 0.1 }))],
  mistake: ["marks", 0.75, -21.5, 0, (o) => (bar(o, 0, N.D4, { gain: 0.5, decay: 0.16, hard: 0.25 }), bar(o, 0.12, N.Bb3, { gain: 0.6, decay: 0.26, hard: 0.2 }))],
  blunder: ["marks", 0.95, -18, 0, (o) => (wood(o, 0, { gain: 1.1, weight: 1, hard: 0.42 }), bar(o, 0.004, N.F3, { gain: 0.5, decay: 0.2, hard: 0.2 }), bar(o, 0.15, 164.81 * 0.7492, { gain: 0.7, decay: 0.3, hard: 0.14 }))],
  missed: ["marks", 0.85, -23, 0, (o) => (bar(o, 0, N.D4, { gain: 0.45, decay: 0.2, hard: 0.2 }), bar(o, 0.13, N.Cs5, { gain: 0.42, decay: 0.34, hard: 0.15 }))],

  // Training
  correct: ["training", 0.7, -20.5, 0, (o) => (bar(o, 0, N.Fs4, { gain: 0.5, decay: 0.18, hard: 0.45 }), bar(o, 0.085, N.A4, { gain: 0.55, decay: 0.28, hard: 0.45 }))],
  incorrect: ["training", 0.5, -23, 0, (o) => (bar(o, 0, N.G3, { gain: 0.5, decay: 0.09, hard: 0.1 }), bar(o, 0.13, N.Fs4 / 2, { gain: 0.5, decay: 0.11, hard: 0.1 }))],
  solved: ["training", 1.4, -18.5, 0, (o) => [N.D4, N.Fs4, N.A4, N.D5].forEach((f, i) => bar(o, i * 0.085, f, { gain: 0.5 + i * 0.04, decay: 0.28 + i * 0.1, hard: 0.45 }))],
  session: ["training", 2.2, -18, 0, (o) => ([[0, N.A3], [0.14, N.D4], [0.28, N.E4], [0.42, N.A4]].forEach(([t, f]) => bar(o, t, f, { gain: 0.52, decay: 0.34, hard: 0.35 })), [N.D3, N.Fs4, N.D5].forEach((f, i) => bar(o, 0.62 + i * 0.014, f, { gain: 0.52, decay: 0.7, hard: 0.3 })))],
  hint: ["training", 0.8, -26, 0, (o) => (bar(o, 0, N.A5, { gain: 0.32, decay: 0.3, hard: 0.15 }), bar(o, 0.05, N.D6, { gain: 0.2, decay: 0.34, hard: 0.1 }))],
  // The two notes of Mistake turned around and carried home.
  retry: ["training", 1.5, -18.5, 0, (o) => [[0, N.Bb3], [0.11, N.D4], [0.22, N.F4], [0.36, N.Bb3 * 2]].forEach(([t, f], i) => bar(o, t, f, { gain: 0.52 + i * 0.03, decay: 0.26 + i * 0.12, hard: 0.4 }))],

  // Setting up a position. Last in the list, so the sounds above keep their own random numbers.
  pickUp: ["board", 0.1, -16, 0, (o) => tape(o, 0, "placement", { speed: 1.24, soft: 0.35 })],
  takeOff: ["board", 0.16, -13, 0, (o) => tape(o, 0, "placement", { speed: 0.84, soft: 0.6 })],
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const catalogue = {};
for (const [index, [id, [category, length, loudness, impact, draw]]] of Object.entries(SOUNDS).entries()) {
  seed = 1000 + index;
  const dry = new Float64Array(Math.round(length * SR));
  draw(dry);
  const wet = category === "board" ? dry : room(dry, category === "results" || id === "brilliant" ? 1 : 0.6);
  let level = 0;
  const window = Math.round(0.04 * SR);
  for (let i = 0, sum = 0; i < wet.length; i++) {
    sum += wet[i] ** 2 - (i >= window ? wet[i - window] ** 2 : 0);
    level = Math.max(level, Math.sqrt(Math.max(0, sum) / window));
  }
  // Recordings keep their own shape, so for them the number is the highest peak and nothing is limited.
  const recorded = category === "board";
  const gain = 10 ** ((recorded ? loudness : loudness + 5) / 20) / (recorded ? wet.reduce((m, v) => Math.max(m, Math.abs(v)), 0) : level);
  // Nothing is stored below -66 dB, where the tail can no longer be heard.
  let end = wet.length;
  while (Math.abs(wet[end - 1] * gain) < 0.0005) end--;
  const pcm = Buffer.alloc(end * 2);
  let peak = 0;
  for (let i = 0; i < end; i++) {
    // Rounds off the few samples above -3 dB, so nothing ever clips.
    const x = wet[i] * gain;
    const soft = recorded || Math.abs(x) < 0.5 ? x : Math.sign(x) * (0.5 + 0.21 * Math.tanh((Math.abs(x) - 0.5) / 0.21));
    const y = soft * Math.min(1, (end - 1 - i) / ((recorded ? 0.008 : 0.03) * SR));
    peak = Math.max(peak, Math.abs(y));
    pcm.writeInt16LE(Math.round(y * 32767), i * 2);
  }
  const file = `${OUT}/${id}.flac`;
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", String(SR), "-ac", "1", "-i", "-", "-ar", "32000", "-map_metadata", "-1", "-fflags", "+bitexact", "-compression_level", "12", file], { input: pcm });
  catalogue[id] = { category, ms: Math.round((end / SR) * 1000), impact: Math.round(impact * 1000), ...(id === "brilliant" && { gain: 1.6 }) };
  if (process.argv.includes("--report")) console.log(id.padEnd(12), category.padEnd(9), `${length}s`.padEnd(6), `peak ${(20 * Math.log10(peak)).toFixed(1)} dB`);
}
writeFileSync("src/config/sounds.json", `${JSON.stringify({ directory: "/sounds/v2", sounds: catalogue }, null, 2)}\n`);
