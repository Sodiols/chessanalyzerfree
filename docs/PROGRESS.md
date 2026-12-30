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
| M06 Accounts | Done locally, no hosted project | Migrations, access rules, saving, sharing, limits and restore on PGlite, and on the real local Supabase stack in CI. |
| M07 Statistics and openings | Done | Unit tests, and a live import of 40 Lichess games. |
| M08 Training | Done | Generation, rejection reasons, schedule and time zone tests. Full loop in the browser. |
| Plytrace brand | Done | One source for the logo (`src/config/brand.json`). Checked in the header, footer, home, sign-in, report, print, favicon at 16 px and social preview. |
| Move badges | Done | All ten labels, four corners, both orientations, castling, en passant, underpromotion, cancelling mid-flight, reduced motion and hidden answers in a browser. Filmed frame by frame. |
| Sound | Done, not checked in Safari | 34 original sounds, approved by ear by the owner. Landing heard within 23 ms of the picture in Chromium. Decoding and playback also pass in Firefox. |
| M09 Release readiness | Local part done | CSP with real workers, secret check, clean install and build. Nothing is deployed. |
| M10 CI and real Supabase | Done in CI | See below. |

## M10

First CI run (52778341911, commit 5c29e8d): `checks` and `browser` passed, 36 browser tests included. `database` failed in the lint step only.

- Cause: Supabase's own function `extensions.apply_pg_net_grants()`, owned by `supabase_admin`. It creates a helper while it runs, so a static check reports SQLSTATE 42883. Confirmed in the `supabase/postgres` source and by an ownership query in CI. Not related to this project's migrations.
- Fix: lint `public,private`. The script also plants a broken function in each schema and requires the lint to fail, so the check stays honest.
- Second failure, run 52782002135: one Firefox test timed out opening a page. Reproduced on the committed build in about 1 of 100 page loads under load: the browser had recorded the load event after 565 ms, the page was complete and nothing was loading, but Playwright 1.62.1 did not report it. `tests/e2e/support.ts` now accepts a navigation only when the browser itself recorded that finished load, and otherwise fails with the page state in the message. A page that is really stuck was checked and still fails. In about 1,000 guarded loads it was needed twice. One other rejection was seen before the state was reported, and its cause is not known.
- Migration review for the free plan: both existing migrations apply to real Supabase without extensions, superuser rights or changes. One gap found: only the number of games was limited, so a single account could have filled 500 MB. `20261231000001_storage_quota.sql` adds limits for total size, shares, attempts and usernames.
- New real-stack tests: Auth, PostgREST, isolation, saving after a lost answer, sync to a second device, sharing, end date, revocation, tampered tokens, account deletion, the server throttle, the browser account journey with links from captured email, and backup with restore.
- History scan: no credentials, keys, environment files or local paths in any commit. Commits show the author's Git email address, which is public in this repository.
- Actions moved off the deprecated Node 20 runtime. The Supabase CLI is pinned to 3.8.0.

## Last full run

- `npm run lint`, `npm run typecheck`: clean.
- `npm test`: 188 passed (17 files).
- `npm run test:e2e`: Chromium 47 passed. Firefox 8 passed. WebKit 7 passed, 1 skipped (sound, see below). Firefox and WebKit run the core subset on purpose. The groups were run separately; one Chromium test failed on an ambiguous locator, was corrected and passed when its file was run again.
- `npm run test:cloud`: 5 passed against the stand-in. Before the redesign, 5 passed in CI against real Supabase.
- `npm run test:stack`: 14 passed in CI against real Supabase, before the redesign. Backup and restore rehearsal: passed in CI. Neither was repeated, and no database code changed.
- `npm run motion:record`: 26 clips. In the film the Brilliant landing follows the piece by 350 ms on desktop and 355 ms on a phone, against 352 ms by design. No clipped samples.
- `npm run check:secrets`: clean. `npm audit --omit=dev`: 0 vulnerabilities.
- `npm run test:live`: 4 passed before the redesign. Not repeated, because the provider code did not change.

`npm run test:e2e` tests guest mode. If `.env.local` holds Supabase values, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to empty for the build and the run, or the check that account pages do not exist fails.

Run the browser suites one after another. With three at once on this machine the engine tests ran out of time, and they passed when run alone.

## Not verified

- A hosted Supabase project: its Auth settings, email templates, custom SMTP, real mail delivery, and restoring into it.
- `supabase start` on this Windows machine: no Docker. It is only run in CI on Linux.
- Vercel, including whether Chess.com accepts requests from its addresses.
- Lichess verification against live Lichess. Only the refusal paths were tested.
- The shared provider throttle between separate Vercel instances. The app's own throttle code and its lease were tested against real Supabase from one process.
- Sound in Safari. Playwright's WebKit for Windows has no Web Audio. The app stays silent there without errors. FLAC and the calls used are supported by Safari, but that needs a real device.
- Phones and tablets. Touch and small screens were emulated in Chromium.
- Screen readers. Checked with axe, roles and keyboard only.

## Risks

- Label thresholds rest on judgment and one compared game.
- Standard analysis is slow in Firefox here and often stops at its time limit. The depth reached is shown.
- The app's own license is not chosen, and the GPL-3.0 engine distribution should be reviewed before launch.

## Next

1. Open the app once in Safari and on a real phone, and check the sound there.
2. Create a Supabase project, apply the three migrations and set up Auth, following OPERATIONS.md. Needs the owner's approval.
3. Create a Vercel preview and run the smoke check there. Needs the owner's approval.
4. Compare labels with 20 or more analyzed games and adjust thresholds, raising `EVAL_VERSION`.
