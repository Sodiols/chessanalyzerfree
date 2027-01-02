# Operations

Nothing has been deployed. No remote project, database or provider setting has been created or changed.

## Vercel

1. Push the repository to GitHub and import it in Vercel. Framework: Next.js. Build command: `npm run build`. No other settings are needed.
2. Set variables from `.env.example`. Set `NEXT_PUBLIC_SITE_URL` to the final address. Public values are fixed at build time, so redeploy after changing them.
3. Use separate Supabase projects and keys for Preview and Production. With one project only, leave the Supabase values empty for Preview, which then runs in guest mode.
4. Check the plan. The Vercel Hobby plan is for non-commercial use, so confirm the terms before charging money.

Smoke check after each deployment:

- `/` loads, and `/engine/stockfish-19.0.2/stockfish-19-lite-single.wasm` answers with `application/wasm` and `immutable`.
- Paste a PGN. The analysis starts by itself. The browser console shows no policy errors.
- Import one Lichess link and one Chess.com link. **Chess.com from Vercel addresses is unverified and may be refused.** If so, PGN import still works.
- With accounts: sign up, save a game, share it, open the link in a private window, turn it off, reload.

Roll back with "Instant Rollback" in Vercel. Migrations are only ever added, so older code must keep working with the newer schema.

## Supabase

Local, needs Docker:

```bash
npx supabase@3.8.0 start
```

This applies all migrations. Local email appears at http://127.0.0.1:24324. The ports are not the Supabase defaults on purpose, see `scripts/check-ports.sh`. Stop it with `npx supabase@3.8.0 stop`. To run the same tests as CI on Linux or macOS:

```bash
node scripts/stack-env.mjs .env.stack
set -a; . ./.env.stack; set +a
npm run test:stack
npm run build:cloud-test && npm run test:cloud
```

The `database` job in CI does this on every push, then lints the schemas and rehearses a restore. It never contacts a hosted project.

### Why lint is limited to `public,private`

`supabase db lint` without `--schema` also checks schemas that Supabase manages. Its function `extensions.apply_pg_net_grants()` creates `extensions.grant_pg_net_api_access()` while it runs, so a static check finds the helper missing (SQLSTATE 42883) on every fresh database. Both come from migration `20261106000000_pg_net_grants_as_postgres.sql` in `supabase/postgres`. This project does not use `pg_net` and must not change those functions. `scripts/check-lint.sh` confirms the owner, lints both application schemas, and plants a broken function in each to prove that the lint still fails on real errors. If a new schema is added, add it there.

Remote:

```bash
npx supabase link --project-ref <ref>
npx supabase db push --dry-run
npx supabase db push
```

Migrations run in file name order: `20261230000001_core.sql`, `20261230000002_provider_throttle.sql`, `20261231000001_storage_quota.sql`, `20270102000001_chesscom_verification.sql`. Never edit one after it has been applied anywhere. Do not use `supabase config push`: `supabase/config.jsonc` has local addresses and raised rate limits.

Then in the dashboard:

1. Auth, URL configuration: set the site URL, and add `https://<domain>/auth/confirm` as a redirect.
2. Auth, email templates: use `supabase/templates/confirmation.html` for confirmation. Its link is `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=signup`, which works on any device. For recovery use the same with `type=recovery`. The default templates also work, but only in the browser that asked for them. CI tests the first style for confirmation and the default style for recovery.
3. Custom SMTP: needed before public sign-up. The built-in sender allows 2 emails an hour for the whole project, on every plan. Guest mode does not depend on email.
4. Copy the project URL and publishable key. Set `SUPABASE_SECRET_KEY` only on the server.

Chess.com verification needs no setting of its own. It works as soon as accounts and `SUPABASE_SECRET_KEY` are set and the migration `20270102000001_chesscom_verification.sql` is applied. How long Chess.com takes to publish a changed profile is not documented.

Optional Lichess verification: set `LICHESS_CLIENT_ID` to a stable name such as the domain. Lichess needs no registration. The redirect is `<site>/api/link/lichess/callback`. **Unverified against live Lichess.**

## Capacity on the free plan

Limits from the pricing page on 2026-12-30: 500 MB database, 1 GB files (unused here), 5 GB egress and 5 GB cached egress, paused after a week without activity. Recheck before release.

- Measured: 4.9 KB per saved 125-ply game with analysis and all indexes (60 games in PGlite). A shared report of the same game is 15 to 16 KB of JSON before compression, so shares can outweigh games.
- Plan with 10 KB per game to leave room for training and bloat: 400 MB is about 40,000 games.
- Each account is limited by triggers to 1,000 games, 200 shared links, 20,000 attempts, 20 usernames and 25 MB in total. An ordinary full library uses about 5 MB. Without these, one account could fill the database. They do not stop someone from creating many accounts. If that happens, close sign-up in Auth first. CAPTCHA would need a change in the sign-up form before it can be switched on.
- Act at 300 MB, stop adding features that store data at 400 MB. Never delete private history to make room.

```sql
select pg_size_pretty(pg_database_size(current_database())) as total;
select relname, pg_size_pretty(pg_total_relation_size(relid)) as size, n_live_tup as rows
from pg_stat_user_tables order by pg_total_relation_size(relid) desc;
```

A paused project does not affect guests. Signed-in people keep working locally and see which games are not saved.

## Backup and restore

The free plan has no managed backups. Run weekly and before each migration, and keep the files encrypted because they hold private games and email addresses.

```bash
npx supabase db dump --data-only --use-copy --exclude private.provider_leases --file backup.sql
```

Restore into an empty project with the same migrations applied:

```bash
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -f backup.sql
```

The dump includes accounts and password hashes. `private.provider_leases` is left out because the migrations already create its two rows.

`scripts/check-restore.mjs` rehearses exactly these commands in CI: back up, wipe, restore, sign in with the old password, compare the game, and check that another account cannot read it. Restoring into a hosted project is **unverified**.

People can export their own games as PGN, or everything as JSON, in Settings.

## If something leaks

Rotate the secret key in Supabase, update Vercel and redeploy. The key can only be used from the server for throttling and verifying usernames, but it bypasses access rules, so treat a leak as a data incident. `npm run check:secrets` runs in CI.

## Decisions left to the owner

- The name, domain and license of the app, and a review of the GPL-3.0 engine distribution.
- A privacy contact and the legal text for the countries served.
- Whether anything will be paid. No billing code exists.

A future dedicated analysis worker would accept: position history, depth, time and line limits, and an idempotency key. It would return the same `SearchResult` with engine build and `verified` provenance. It needs a per-user job limit, a hard time limit, cancellation by job ID and a monthly cost cap before it is switched on. Entitlements must come from a server-side payment record.
