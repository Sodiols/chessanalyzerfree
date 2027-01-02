/** An even glide with a soft end. No frame at 60 Hz covers more than an eighth of the way, which is what makes it look smooth. */
export const GLIDE = "cubic-bezier(0.3, 0.35, 0.5, 1)";

const board = (fen: string) => {
  const out = new Map<string, string>();
  fen.split(" ")[0].split("/").forEach((row, r) => {
    let file = 0;
    for (const c of row) {
      if (c >= "1" && c <= "8") file += Number(c);
      else out.set("abcdefgh"[file++] + (8 - r), c);
    }
  });
  return out;
};
const white = (piece: string) => piece < "a";
const distance = (a: string, b: string) => Math.hypot(a.charCodeAt(0) - b.charCodeAt(0), Number(a[1]) - Number(b[1]));

/** `piece` is what stands on `to` afterwards, such as "wQ". */
export type Glide = { from: string; to: string; piece: string };

/** Which piece has to travel where to get from one position to another. Works in both directions, for castling and promotion too. */
export function glides(before: string, after: string): Glide[] {
  const [old, next] = [board(before), board(after)];
  const left = [...old].filter(([square, piece]) => next.get(square) !== piece);
  const out: Glide[] = [];
  for (const [to, piece] of [...next].filter(([square, p]) => old.get(square) !== p)) {
    const near = ([a]: [string, string], [b]: [string, string]) => distance(a, to) - distance(b, to);
    // A promoting pawn changes its piece on the way, always by one step.
    const source = left.filter(([, p]) => p === piece).sort(near)[0] ?? left.filter(([square, p]) => white(p) === white(piece) && distance(square, to) < 1.5).sort(near)[0];
    if (!source) continue;
    left.splice(left.indexOf(source), 1);
    out.push({ from: source[0], to, piece: `${white(piece) ? "w" : "b"}${piece.toUpperCase()}` });
  }
  return out;
}
