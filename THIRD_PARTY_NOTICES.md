# Third-party notices

| Component | Version | License | Notes |
| --- | --- | --- | --- |
| Stockfish.js (Stockfish 19 Lite, single-threaded WASM) | 19.0.2 | GPL-3.0 | Unmodified npm build. Runs in its own Web Worker and talks to the app only through UCI text. License, hashes, source link and build command are served next to the files in `/engine/stockfish-19.0.2/`. Network `nn-61e7af4bb97d` by Chris Bao (sscg13). |
| lichess-org/chess-openings | commit `468fab65` | CC0-1.0 | `data/openings`, processed by `scripts/build-openings.mjs` |
| Chess pieces by Colin M.L. Burnett | with react-chessboard 5.12.4 | CC BY-SA 3.0 (also offered under GPL and BSD) | Default set |
| Archivo | 6.0.1 (Fontsource) | OFL-1.1 | Self-hosted |
| Lucide | 1.97.0 | ISC | Icons |
| chess.js | 1.4.0 | BSD-2-Clause | |
| Next.js, React, Radix UI, Recharts, Tailwind CSS, Zod, react-chessboard, supabase-js, @supabase/ssr, clsx, tailwind-merge | see `package-lock.json` | MIT | |
| idb | 8.0.4 | ISC | |
| Chess piece recordings by el_boss | Freesound 546119, 546120, 546121 | CC0-1.0 | `data/sounds`, processed by `scripts/build-sounds.mjs` |
| Plytrace logo and other sounds | | Original to this project | `scripts/build-brand.mjs` (wordmark drawn from Archivo outlines) and `scripts/build-sounds.mjs` |
| Lichess game `q7ZvsdUF` (test fixture) | | CC0-1.0 | Public Lichess game |

Before a public launch, have someone qualified confirm how GPL-3.0 applies to distributing this engine alongside the app, and choose a license for the app itself.
