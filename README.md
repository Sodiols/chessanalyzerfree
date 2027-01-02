# Plytrace

Replay your game. Find the turning point. Import a finished game from Chess.com, Lichess or a PGN, see and hear the quality of every move on the board with Stockfish in your browser, and practise the decisions that mattered. Or set up any position in the Position Studio and play it against the computer, alone, or with analysis. It works without an account and keeps games on the device.

A ply is one player's move. The name lives in `src/config/site.ts`, the drawn logo in `src/config/brand.json`, and the package, database and export formats keep their technical name `chess-analysis`.

## Run it

Needs Node.js 22 or later.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. No configuration is needed for guest mode.

For a production build, run `npm run build` and then `npm start`.

## Checks

| Command | What it covers |
| --- | --- |
| `npm run lint`, `npm run typecheck` | Static checks |
| `npm test` | Unit tests, the real engine in Node, and the migrations and access rules on PostgreSQL (PGlite) |
| `npm run build && npm run test:e2e` | The production build in Chromium, Firefox and WebKit |
| `npm run build:cloud-test && npm run test:cloud` | Account flows against a local stand-in for Supabase |
| `npm run test:stack` | The same code against a running `supabase start` (see OPERATIONS.md) |
| `npm run check:secrets` | No credentials in the source or browser files |
| `npm run test:live` | Opt-in requests to the real Chess.com and Lichess |
| `npm run bench:engine` | Engine timings in real browsers against a running build |
| `npm run motion:record` | Films badges and sound from a build into `.artifacts` (needs ffmpeg) |

Browser tests need `npx playwright install` once.

## Where things are

- `src/domain`: chess, scoring and explanations. No React, no network.
- `src/features`: imports, analysis, openings, statistics, training, reports, accounts, storage and the studio.
- `src/features/studio`: the board editor, its checks, games from any position, and saved positions.
- `src/features/continue`: games that go on from a moment of an imported one, the comparison of both, and challenges.
- `src/features/analysis/labels.tsx`: how each move quality looks and moves. `src/components/flight.ts`: the Brilliant entrance.
- `src/features/sound`: what is heard and when. `npm run sounds:build` and `npm run brand:build` rewrite the sound and logo files.
- `src/app`: pages and API routes.
- `supabase/migrations`: tables, access rules and functions.
- `docs/ARCHITECTURE.md`: decisions, limits and measurements.
- `docs/OPERATIONS.md`: deploying, Supabase, backups and capacity.
- `docs/PROGRESS.md`: status, evidence and open risks.

## Licenses

The Stockfish build is GPL-3.0 and is served unmodified with its license and source details. See `THIRD_PARTY_NOTICES.md`. This project's own license has not been chosen yet.
