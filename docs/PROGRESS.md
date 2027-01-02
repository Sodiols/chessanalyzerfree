# Progress

Last updated 2027-01-02. Evidence is from this machine (Windows 11, Node 24) unless noted.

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
| Sound | Done, not checked on a real Safari or phone | Pieces are CC0 recordings of a wooden board since 2027-01-02. Notes for quality and results are synthesized and off by default. Landing heard within 23 ms of the picture in Chromium. Decoding and playback also pass in Firefox, and in WebKit on Linux in CI. Good and forced moves sound like the piece alone. |
| One automatic analysis | Done | Starts when a game is opened, at depth 16, on up to six engines. 125 half-moves in 20 to 24 s, before 91 s. |
| Chess.com verification | Done, not seen with a changed profile | A code in the public profile. Unit, database and browser tests, and live requests for an existing and a missing player. |
| Position Studio | Done, not checked on a real phone | `/studio`. 51 unit and database tests and 26 browser tests, one of them from an empty board to a won, saved, reloaded and analyzed game in three browsers. Fits from 320 to 1920 px and on a phone held sideways. Pictures and a recording in `docs/studio`. |
| Continue from a position | Done, not checked on a real phone | `/continue`. 13 unit tests and 16 browser tests, one of them with a real Lichess game of 125 half-moves, from an engine-confirmed blunder to the comparison and back, with the stored original unchanged. Pictures and a recording in `docs/continue`. |
| M09 Release readiness | Local part done | CSP with real workers, secret check, clean install and build. Nothing is deployed. |
| M10 CI and real Supabase | Done in CI | See below. |

## M10

First CI run (52778341911, commit 5c29e8d): `checks` and `browser` passed, 36 browser tests included. `database` failed in the lint step only.

- Cause: Supabase's own function `extensions.apply_pg_net_grants()`, owned by `supabase_admin`. It creates a helper while it runs, so a static check reports SQLSTATE 42883. Confirmed in the `supabase/postgres` source and by an ownership query in CI. Not related to this project's migrations.
- Fix: lint `public,private`. The script also plants a broken function in each schema and requires the lint to fail, so the check stays honest.
- Second failure, run 52782002135: one Firefox test timed out opening a page. Reproduced on the committed build in about 1 of 100 page loads under load: the browser had recorded the load event after 565 ms, the page was complete and nothing was loading, but Playwright 1.62.1 did not report it. `tests/e2e/support.ts` now accepts a navigation only when the browser itself recorded that finished load, and otherwise fails with the page state in the message. A page that is really stuck was checked and still fails. In about 1,000 guarded loads it was needed twice. One other rejection was seen before the state was reported, and its cause is not known.
- Third failure, run 52804675021 (commit bda5e72): `supabase start` could not bind 54322, "address already in use", on a fresh machine. The same commit passed when run again (52806000329), so it is intermittent. CI reports that Linux gives ports 32768 to 60999 to outgoing connections. The Supabase defaults lie inside that range, and the job opens hundreds of connections before the start, so one of them holding the port is the likely cause. The process itself could not be named, because the machine was gone. Fix: the stack uses 24320 to 24324 and the stand-in 24399. `scripts/check-ports.sh` checks before the start that the ports are free and outside the range, and names the process if not. The stack is always stopped at the end and the ports are checked again.
- Fourth failure, run 52809009371: WebKit reports a page error when a test leaves a page while a link preload is arriving. Reproduced with a delaying proxy, 35 errors in 10 early departures and none when the page was quiet first. WebKit tests now let the page finish. The message is not filtered out.
- Found on the way: on a slow machine, text typed into the account forms before React took over was lost, and the form then refused to submit. It happened in 3 of 6 local runs. The fields are now inactive until the page is ready, and 10 of 10 runs passed.
- **Verified: run 52811000209 (commit adb5c23) passed all three jobs.** 189 unit and database tests, 63 browser tests in Chromium, Firefox and WebKit, 5 account tests against the stand-in and 5 against real Supabase, 14 real-stack tests, the schema lint with its planted errors, and backup with restore. No test, lint or restore step was removed.
- Migration review for the free plan: both existing migrations apply to real Supabase without extensions, superuser rights or changes. One gap found: only the number of games was limited, so a single account could have filled 500 MB. `20261231000001_storage_quota.sql` adds limits for total size, shares, attempts and usernames.
- New real-stack tests: Auth, PostgREST, isolation, saving after a lost answer, sync to a second device, sharing, end date, revocation, tampered tokens, account deletion, the server throttle, the browser account journey with links from captured email, and backup with restore.
- History scan: no credentials, keys, environment files or local paths in any commit. Commits show the author's Git email address, which is public in this repository.
- Actions moved off the deprecated Node 20 runtime. The Supabase CLI is pinned to 3.8.0.

## Continue from a position, 2027-01-02

Last full run with both new features, on this machine:

- `npm run lint`, `npm run typecheck`, `npm run build`, `npm run check:secrets`: clean.
- `npm test`: 265 passed (26 files).
- `npm run test:e2e`: 112 passed, 1 skipped as before. Chromium 93 with four workers, then Firefox and WebKit together 19 with two. Run one group after the other: with all three at once the Firefox engine tests can run out of time.
- `npm run test:cloud`: 6 passed against the stand-in.
- One older test file changed: `engine.spec.ts` now matches the button "Continue" exactly, because "Continue from here" contains the same word.
- Not run: `test:stack` and the restore rehearsal (no Docker here), and CI. Neither feature changes a migration or anything on a server.

## Position Studio, 2027-01-02

- `npm run lint`, `npm run typecheck`, `npm run build`, `npm run check:secrets`: clean.
- `npm test`: 252 passed (25 files). None of the earlier tests was changed, except that the page list in `pages.spec.ts` now has `/studio` in it.
- `npm run test:e2e` on this machine, all three browsers at once: 93 passed, 1 skipped as before, 1 failed. The failure was the older Firefox test "cancel, continue from the checkpoint": its 8 second limit ran out while other Firefox engines were working. Alone it passed 3 of 3.
- Found by the tests and fixed: a tap on the palette did nothing on a phone, because the board library took the mouse events after the tap for a drag. The opening generator could end in Fool's Mate, which is in the catalogue.
- The navigation has one more entry, so it folds into the menu below 1024 px instead of 768.

Limits:

- A position that is not saved is lost when the page is left or reloaded.
- The check covers the rules for playing on. It does not prove that a game could have led to the position.
- The seven levels are in order of strength, but nobody has measured them against people, so no ratings are shown. Beginner can still be too strong for someone who has just learned the moves.
- Moves are judged against the line on the board. A long game with many variations is analyzed one line at a time.
- A continued game is kept in this browser only. Deleting one also removes its try from the challenge count.
- Beating the computer at a level is no measure of the original opponent, and the result says so.
- The Supabase version of the library is written and tested against a stand-in and PGlite, and is not connected.

## Last full run

- `npm run lint`, `npm run typecheck`: clean.
- `npm test`: 189 passed (17 files) in CI. Locally the unit part passed again, 169.
- `npm run test:e2e`: 63 passed in CI, with nothing skipped: Chromium 47, Firefox 8, WebKit 8. Firefox and WebKit run the core subset on purpose. On Windows one WebKit sound test is skipped, because that build has no Web Audio.
- `npm run test:cloud`: 5 passed locally and in CI against the stand-in, and 5 in CI against real Supabase.
- `npm run test:stack`: 14 passed in CI. Backup and restore rehearsal: passed in CI.
- `npm run motion:record`: filmed again after the sound change. The Brilliant landing follows the piece by 350 ms on desktop and phone, against 352 ms by design. No clipped samples.
- `npm run check:secrets`: clean. `npm audit --omit=dev`: 0 vulnerabilities.
- `npm run test:live`: 4 passed before the redesign. Not repeated, because the provider code did not change.

`npm run test:e2e` tests guest mode. If `.env.local` holds Supabase values, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to empty for the build and the run, or the check that account pages do not exist fails.

Run the browser suites one after another. With three at once on this machine the engine tests ran out of time, and they passed when run alone.

## Not verified

- A hosted Supabase project: its Auth settings, email templates, custom SMTP, real mail delivery, and restoring into it.
- `supabase start` on this Windows machine: no Docker. It is only run in CI on Linux.
- Vercel, including whether Chess.com accepts requests from its addresses.
- A Chess.com profile that really carries the code, and how long Chess.com takes to publish it.
- Lichess verification against live Lichess. Only the refusal paths were tested.
- The shared provider throttle between separate Vercel instances. The app's own throttle code and its lease were tested against real Supabase from one process.
- Sound on a real Safari, iPhone or iPad. WebKit on Linux plays it in CI, which is the same engine but not the same audio system.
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
