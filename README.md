# Chess Analysis

Import a finished game from Chess.com, Lichess or a PGN, analyze it with Stockfish in your browser, see which decisions mattered, and practise them until they stick. It works without an account and keeps games on the device.

"Chess Analysis" is a working title. Rename the product in `src/config/site.ts`.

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

Browser tests need `npx playwright install` once.

## Where things are

- `src/domain`: chess, scoring and explanations. No React, no network.
- `src/features`: imports, analysis, openings, statistics, training, reports, accounts and storage.
- `src/app`: pages and API routes.
- `supabase/migrations`: tables, access rules and functions.
- `docs/ARCHITECTURE.md`: decisions, limits and measurements.
- `docs/OPERATIONS.md`: deploying, Supabase, backups and capacity.
- `docs/PROGRESS.md`: status, evidence and open risks.

## Licenses

The Stockfish build is GPL-3.0 and is served unmodified with its license and source details. See `THIRD_PARTY_NOTICES.md`. This project's own license has not been chosen yet.
