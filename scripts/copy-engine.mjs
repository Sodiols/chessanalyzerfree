// Copies the pinned Stockfish build to a versioned same-origin path, refusing any file whose hash changed.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const engine = JSON.parse(await readFile(path.join(root, "src/config/engine.json"), "utf8"));
const pkgDir = path.join(root, "node_modules", engine.package);
const pkg = JSON.parse(await readFile(path.join(pkgDir, "package.json"), "utf8"));
if (pkg.version !== engine.version) throw new Error(`Expected ${engine.package}@${engine.version}, found ${pkg.version}`);

const out = path.join(root, "public", engine.directory);
await mkdir(out, { recursive: true });
for (const kind of ["js", "wasm"]) {
  const source = path.join(pkgDir, "bin", engine[kind]);
  const hash = createHash("sha256").update(await readFile(source)).digest("hex");
  if (hash !== engine.sha256[kind]) throw new Error(`${engine[kind]}: hash ${hash} does not match the pinned build`);
  await copyFile(source, path.join(out, engine[kind]));
}
await copyFile(path.join(pkgDir, "Copying.txt"), path.join(out, "LICENSE-GPL-3.0.txt"));
await writeFile(
  path.join(out, "SOURCE.txt"),
  `${engine.name}
Distributed unmodified from the npm package ${engine.package}@${engine.version}.
SHA-256 ${engine.js}: ${engine.sha256.js}
SHA-256 ${engine.wasm}: ${engine.sha256.wasm}
Neural network: ${engine.net}

Corresponding source and build script: ${engine.source}
Build (emscripten 6.0.9): npm run build-single-lite
Upstream engine: ${engine.upstream}
License: GNU GPL v3, see LICENSE-GPL-3.0.txt
`,
);
console.log(`Engine ready: ${engine.build}`);
