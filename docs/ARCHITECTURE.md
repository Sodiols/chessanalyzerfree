# Architecture

Decisions, verified facts and limits. Checked on 2026-12-30 unless noted.

## Shape

- One Next.js App Router application. `src/domain` holds chess and scoring rules with no React or network code. `src/features` holds imports, analysis, openings, statistics, training, reports, accounts and storage.
- Guests are complete users. Games, analysis and training live in IndexedDB (`src/features/storage/store.ts`), one database per identity (`guest` or `user-<id>`), with an in-memory fallback.
- Analysis runs in a Web Worker in the browser. No Stockfish on the server.
- Supabase is optional. Without its two public variables the account, sync and sharing pages do not exist (404) and nothing links to them.
- Every page is rendered per request so that scripts carry a fresh CSP nonce. This costs one function call per page view.

## Contracts

| Contract | File | Notes |
| --- | --- | --- |
| Game record | `src/domain/game.ts` | Position 0 is the start, position i is after ply i. Unknown fields stay absent. |
| Scores | `src/domain/evaluation.ts` | Always White's side. Centipawns and mate distance are separate types. Flipped once, in `toWhite`. |
| Engine | `src/features/analysis/engine/types.ts` | `initialize`, `analyzePosition`, `newGame`, `stop`, `dispose`. A remote engine would implement the same interface. |
| Analysis | `src/features/analysis/analyze-game.ts` | Two passes with cancel, cache and resume. |
| Labels and accuracy | `src/domain/scoring.ts` | `EVAL_VERSION` must change with any rule change. |
| Shared report | `src/features/reports/snapshot.ts` | The only shape that can leave a private library. |
| Cloud form | `src/features/accounts/compact.ts` | Labels are rebuilt from compact scores. |
| Plans | `src/config/entitlements.ts` | Everything built is free. |

## Providers

| | Chess.com | Lichess |
| --- | --- | --- |
| Used | `/pub/player/{u}/games/archives`, `/pub/player/{u}/games/{YYYY}/{MM}` | `/game/export/{id}`, `/api/games/user/{u}` |
| Links | `/game/live/{id}`, `/game/daily/{id}`, `/live/game/{id}`, `/daily/game/{id}`, `/analysis/game/{type}/{id}` | `/{8}`, `/{8}/white` or `black`, `/{12}` (last 4 removed), `#ply`, `/embed/game/{8}` |
| Limits | Serial access allowed, parallel requests can get 429. Data can lag 12 hours or more. | One request at a time. After 429 wait a full minute. |

Verified live:

- Chess.com has no lookup by game ID, so a link alone is not enough. The app asks for a player and month and then matches type and ID exactly. Live and daily IDs are separate series.
- Chess.com answers requests with a default client User-Agent with a Cloudflare challenge page (HTTP 403). A descriptive User-Agent works from this machine. **Unverified from Vercel addresses.** A refusal is reported with a PGN fallback and is never worked around.
- The support article and the Lichess API reference were read through search summaries because both sites refuse automated page reads.

Safety: the server builds upstream URLs from validated identifiers and fixed hosts, refuses redirects, limits time (20 s) and size, keeps one request per provider in flight, shares identical requests, and waits at least 60 s after a 429. With `SUPABASE_SECRET_KEY` a database lease extends this across Vercel instances. Without it, limits are per instance. Archive responses are never put in a shared cache. Normalized months stay in memory for 90 seconds at most as an answer, and up to four stay longer only to revalidate by ETag.

## Engine

`src/config/engine.json` pins stockfish 19.0.2, lite single-threaded, with SHA-256 for both files. `scripts/copy-engine.mjs` refuses a file that differs. Files are served from a versioned path with immutable caching and their own policy.

Measured on this Windows 11 desktop (12 threads), localhost, production build, one middlegame position. No phone was available. Chromium's CPU throttling does not reach Web Workers, so it says nothing about phones.

| | Chromium 151 | Firefox 153 | WebKit 26.5 |
| --- | --- | --- | --- |
| Download, 1.87 MB uncompressed | 210 ms | 182 ms | 111 ms |
| Start to ready | 178 ms | 285 ms | 296 ms |
| First evaluation | 7 ms | 3 ms | 17 ms |
| Stop to bestmove | 42 ms | 5 ms | 35 ms |
| Depth 12 | 0.12 s | 1.0 s | 0.19 s |
| Depth 16 | 0.8 s | 6.3 s | 1.2 s |
| Depth 18 | 1.8 s | 8 s cap | 2.9 s |

- In the app: the analysis starts by itself when a game is opened, and cancel takes 0.3 s. A 125-ply game takes 20 to 24 s here with six engines sharing the work, against 91 s with one, and the first best move appears after 1.5 s (Chromium, 2027-01-02). Firefox needs several times longer.
- One engine runs for every two threads of the device, at most six, or two when it reports less than 4 GB of memory. `share` in `analyze-game.ts` hands out the positions. A helper that fails gives its position back, so it costs time and not results. The helpers are shut down when the analysis ends.
- The first analysis of a game stands in front of the board until it is finished. "Quick analyze" opens the board at once: best moves come from the first pass as it runs, and badges follow at the end.
- Firefox is about five to eight times slower here (Playwright's build). Standard often reaches its 4 s limit there, so it completes shallower than 16. The interface shows the depth reached.
- There is one analysis: depth 16, 4 s limit, up to 20 moves checked again at 18 with three lines. Results saved before 2027 can say `quick` (depth 12). They stay readable, and opening such a game replaces them.
- Cache key: evaluation version, engine build, depth, time, line count, root moves, start position and full move history. At most 20,000 entries, least recently used first out.

## Scoring e1.2

- Expected score = 1 / (1 + e^(-0.00368208 x centipawns)). The coefficient is the one Lichess publishes. Mate is 1 or 0. Engine WDL is not used because it describes engine games.
- Loss = best minus played, from the same root and the mover's side, never negative.
- Moves with a first-pass loss of 0.04 or more are searched again. If the played move is not in the top lines it gets its own search restricted to that move, at the same budget. Mistake, Blunder, Great and Brilliant need this second search.
- Order: Forced, Book, Brilliant, Great, then Best (engine choice or under 0.001), Excellent 0.02, Good 0.05, Inaccuracy 0.10, Mistake 0.20, Blunder. Book gives way at a loss of 0.10, because the catalogue contains traps such as Fool's Mate. Labels stop at Inaccuracy when the result is no longer in doubt.
- Accuracy a1: per move 100 x e^(-4.5 x loss), then the mean of the arithmetic and harmonic averages. Book and forced moves are left out. Needs 5 scored moves and 80% coverage.
- Calibration: one real 125-ply game compared with Lichess server analysis. 6 of its 7 mistakes and blunders are also marked as errors at depth 12. One game is a sanity check, not a calibration. Thresholds are judgment, and results near a boundary can change between runs.

## Statistics s1 and training p1, r1

- Personal numbers use only games with a chosen side or a linked username.
- Strength: maximum likelihood on the Elo curve inside one site and time control. The newest 30% is predicted from the rest. A range appears only with 30 games, 10 held out, and better prediction than a coin flip and the player's own average. Accuracy, time control difficulty and position difficulty are not inputs, because no held-out data here shows they help. Validation is per player, not across players.
- Exercises: depth 20 or 8 s, four lines, at least depth 14. Up to two answers within 0.02 of the best, everything else at least 0.10 worse. The shallower analysis must agree. Longer lines continue only while there is one clear answer, up to three moves.
- Repetition: 1, 3, 7, 16, 35, 90, 180 days in local calendar days.

## Accounts

- Row level security on every table, owner column repeated on children and enforced by composite foreign keys, column-level grants so that owner, provenance and verification cannot be written by clients.
- `save_game` runs as the caller, in one transaction, and can be repeated.
- Share tokens are 256 bits. The database stores a SHA-256 digest. The token is in the URL fragment, which browsers do not send to servers or in referrers.
- Lichess verification: PKCE, state, no scopes. The token is used once to read the username and then revoked. It is not stored.
- Chess.com verification: Chess.com offers no sign-in to other sites, so a person puts a code in the Location of their public profile and the server looks for it through the public API. The code is an HMAC of the account and the name under the server's secret key: nothing is stored, it stays the same until it is used, and someone else's account cannot use it. Rotating the secret key changes codes that are not used yet, and leaves verified names alone.
- Browser results are stored as `provenance = 'browser'`. No client role can write `verified`.

## Move feedback

One action by the person starts one chain, and every part of it reads the same numbers.

- `usePosition` records each action (`forward`, `back`, `line`, `quick`, `replay`) and a `cue` that goes up when a badge should make an entrance. A rerender, resize, flip, restored position or engine result creates no action, so nothing plays.
- `PIECE_MS` in `src/components/flight.ts` is how long a piece glides, and the badge waits for it. The board library's own animation is off: it began 45 to 70 ms late, crossed up to 24% of the way in one frame and was cut off by a timer. `src/components/glide.ts` works out which pieces travel and the board moves them with the Web Animations API, at most 14% per frame. The sound comes at `TOUCH_MS`, when the piece is nine tenths there.
- The badge is an overlay above the squares, placed in shares of the board with container units. It knows nothing about pieces and takes no pointer events.
- `src/features/sound/plan.ts` is the priority system: one physical sound (mate, promotion, check, castling, en passant, capture, move), then at most one quality sound, then at most one result, never overlapping by design. Praise for the same move is not repeated within 5 seconds.
- `src/features/sound/manager.ts` owns one `AudioContext`, created by the first click, tap or key. Files are decoded earlier with an `OfflineAudioContext`. Sounds are placed on the audio clock ahead of the reported output delay. A new action fades out or cancels the previous plan. Failure to open a device or decode a file ends in silence.
- The pieces are CC0 recordings of a real wooden board (`data/sounds`), cut and mixed by `scripts/build-sounds.mjs`. Only they and the training sounds are on by default. Notes for move quality and results are synthesized and can be turned on in Settings. The air in Brilliant follows the same curve as the flight, and its landing sits at 352 ms in the file. FLAC keeps the start exact, which MP3 and AAC do not. The files are cached for good under a versioned path.
- Settings are in `localStorage` under `plytrace:sound:2`, apart from the game database.

## Known deviations

- Critical moments are not a separate table. They are derived from the stored key lines, which keeps one source of truth.
- There is no profile or preference table because nothing needs one yet.
- TypeScript is 6.0 and ESLint 9 because `eslint-config-next` 16.5 does not accept newer majors. Playwright is 1.62.1 to match the browsers on the development machine.
