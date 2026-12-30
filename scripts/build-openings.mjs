// Turns the vendored lichess-org/chess-openings TSV files (CC0) into a position-keyed lookup.
// Key: piece placement, turn, castling rights and legally capturable en passant square. Move counters are ignored.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";

const COMMIT = "468fab651fdf9d85683f1536b60a90c069b45c32";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const named = new Map();
const passing = new Set();
let lines = 0;
for (const volume of ["a", "b", "c", "d", "e"]) {
  const tsv = await readFile(path.join(root, "data/openings", `${volume}.tsv`), "utf8");
  for (const row of tsv.split(/\r?\n/).slice(1)) {
    if (!row) continue;
    const [eco, name, pgn] = row.split("\t");
    const chess = new Chess();
    const sans = pgn.split(/\s+/).filter((t) => !/^\d+\.+$/.test(t));
    sans.forEach((san, i) => {
      chess.move(san);
      const key = chess.fen().split(" ").slice(0, 4).join(" ");
      if (i === sans.length - 1) {
        if (!named.has(key)) named.set(key, [eco, name]);
      } else passing.add(key);
    });
    lines++;
  }
}
const positions = Object.fromEntries([...named].sort(([a], [b]) => (a < b ? -1 : 1)));
const through = [...passing].filter((k) => !named.has(k)).sort();
await writeFile(
  path.join(root, "src/features/openings/openings.json"),
  JSON.stringify({ source: "lichess-org/chess-openings", commit: COMMIT, license: "CC0-1.0", lines, positions, through }) + "\n",
);
console.log(`${lines} lines, ${named.size} named positions, ${through.length} positions passed through`);
