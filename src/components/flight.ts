/** How long a piece glides to its square. The badge waits for it. */
export const PIECE_MS = 200;
/** When the piece touches the board, for the sound. It is nine tenths there by then, and waiting for the soft end would feel late. */
export const TOUCH_MS = 130;

/** The entrance of a Brilliant move: summoned from a far edge, gathering speed, stopped dead at its resting point. */
export const FLIGHT_MS = 440;
const GATHER = 0.2;
export const ARRIVE = 0.8;
const PEAK = 0.86;

type Point = { x: number; y: number };

/** Where the badge comes from, in squares from the top left of the screen: upper right when that is far enough to build up speed, else mirrored. */
export function origin(column: number, row: number): Point {
  const far = (p: Point) => Math.hypot(p.x - column - 0.82, p.y - row - 0.18) >= 4;
  return [{ x: 7.4, y: 0.6 }, { x: 0.6, y: 0.6 }].find(far) ?? { x: 7.4, y: 7.4 };
}

/** Share of the path covered at time t. A slow first fifth, then acceleration all the way into the anchor. */
export function travelled(t: number): number {
  if (t >= ARRIVE) return 1;
  if (t <= GATHER) return 0.08 * (t / GATHER) ** 2;
  const u = (t - GATHER) / (ARRIVE - GATHER);
  // 0.48 carries on at the speed already gathered. The rest is the pull.
  return 0.08 + 0.48 * u + 0.44 * u ** 2.6;
}

/** One press past the anchor and back. Never a second swing. */
const press = (t: number) => (t <= ARRIVE ? 0 : t < PEAK ? Math.sin(((t - ARRIVE) / (PEAK - ARRIVE)) * (Math.PI / 2)) : Math.cos(((t - PEAK) / (1 - PEAK)) * (Math.PI / 2)) ** 2);

/** Keyframes relative to the resting place, in pixels. `anchor` is the center of the badge at rest. */
export function flight(from: Point, anchor: Point, size: number, board: number): Keyframe[] {
  const dx = anchor.x - from.x;
  const dy = anchor.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;
  // A shallow arc that bends upward, like something thrown. Along the top edge there is no room for that, so it dips instead.
  const side = (dx > 0 ? 1 : -1) * ((from.y + anchor.y) / 2 - Math.abs(dx) * 0.15 < size ? -1 : 1);
  const control = { x: (from.x + anchor.x) / 2 + side * (dy / distance) * distance * 0.15, y: (from.y + anchor.y) / 2 - side * (dx / distance) * distance * 0.15 };
  const last = { x: anchor.x - control.x, y: anchor.y - control.y };
  const speed = Math.hypot(last.x, last.y) || 1;
  const past = { x: (last.x / speed) * 2.6, y: (last.y / speed) * 2.6 };
  const inside = (value: number, scale: number) => Math.min(Math.max(value, (size * scale) / 2), board - (size * scale) / 2);
  const tilt = dx < 0 ? 1 : -1;
  const frames = 32;
  return Array.from({ length: frames + 1 }, (_, i) => {
    const t = i / frames;
    const s = travelled(t);
    const over = press(t);
    const scale = t < ARRIVE ? 0.52 + 0.48 * s : 1 + 0.06 * over;
    const degrees = t < GATHER ? 13 + 5 * (t / GATHER) : 18 * (1 - (s - 0.08) / 0.92);
    const at = (a: number, c: number, b: number, extra: number) => (1 - s) ** 2 * a + 2 * (1 - s) * s * c + s * s * b + extra * over;
    const x = i === frames ? 0 : inside(at(from.x, control.x, anchor.x, past.x), scale) - anchor.x;
    const y = i === frames ? 0 : inside(at(from.y, control.y, anchor.y, past.y), scale) - anchor.y;
    return { offset: t, opacity: Math.min(1, t / 0.08), transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${(tilt * degrees).toFixed(2)}deg) scale(${scale.toFixed(4)})` };
  });
}
