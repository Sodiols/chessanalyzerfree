# Progress

Last updated 2026-12-30. Evidence is from this machine (Windows 11, Node 24) unless noted.

| Milestone | Status | Evidence |
| --- | --- | --- |
| M00 Dependencies | Done | Live Lichess and Chess.com games resolved. Real worker, WASM, mate, stop and restart in three browsers. Timings in ARCHITECTURE.md. |
| M01 Foundation and design | Done | No sideways scrolling at 360, 390, 768, 1366 and 1440 px on every page. No axe violations. |
| M02 Imports | Done | Route, parser and browser tests. Live: 81 Chess.com games from one month, 5,344 half-moves, every final position matched. |
| M03 Engine | Done | Cancel, resume, crash, stale messages, cache keys and switching games. |
| M04 Scoring | Done | Label and accuracy tests. 6 of 7 serious errors agree with Lichess on one real game. |
| M05 Workspace and reports | Done | PGN export read back by two parsers. Printed report inspected. |
| M06 Accounts | Built, not run against real Supabase | Migrations, access rules, saving, sharing, quota and restore on PostgreSQL (PGlite). Browser flows against a local stand-in for the HTTP API. |
| M07 Statistics and openings | Done | Unit tests, and a live import of 40 Lichess games. |
| M08 Training | Done | Generation, rejection reasons, schedule and time zone tests. Full loop in the browser. |
| M09 Release readiness | Local part done | CSP with real workers, secret check, clean install and build. Nothing is deployed. |

## Last full run

- `npm run lint`, `npm run typecheck`: clean.
- `npm test`: 166 passed, 0 skipped (15 files).
- `npm run test:e2e`: Chromium 26 passed, Firefox 5 passed, WebKit 5 passed. Firefox and WebKit run the core subset on purpose.
- `npm run test:cloud`: 5 passed.
- `npm run test:live`: 4 passed.
- `npm run check:secrets`: clean. `npm audit --omit=dev`: 0 vulnerabilities.

Run the browser suites one after another. With three at once on this machine the engine tests ran out of time, and they passed when run alone.

## Not verified

- Real Supabase (Auth, PostgREST, email) and `supabase start`: no Docker here. CI has a database job that has never run.
- CI itself: the repository has not been pushed.
- Vercel, including whether Chess.com accepts requests from its addresses.
- Lichess verification against live Lichess. Only the refusal paths were tested.
- The shared provider throttle across real instances. The SQL is tested, the HTTP call is not.
- Phones and tablets. Touch and small screens were emulated in Chromium.
- Screen readers. Checked with axe, roles and keyboard only.

## Risks

- Label thresholds rest on judgment and one compared game.
- Standard analysis is slow in Firefox here and often stops at its time limit. The depth reached is shown.
- The app's own license is not chosen, and the GPL-3.0 engine distribution should be reviewed before launch.

## Next

1. Push to GitHub and get CI green, especially the database job.
2. Create a Supabase project and a Vercel preview, following OPERATIONS.md, and run the smoke check there.
3. Compare labels with 20 or more analyzed games and adjust thresholds, raising `EVAL_VERSION`.
