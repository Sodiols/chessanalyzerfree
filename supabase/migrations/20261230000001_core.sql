-- Private game library. Every row has an owner, and children repeat the owner so a foreign key can enforce it.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Provider plus exact external ID, or a content fingerprint for uploads.
  local_id text not null check (length(local_id) between 3 and 200),
  source text not null check (source in ('chesscom', 'lichess', 'pgn')),
  external_id text check (length(external_id) <= 100),
  url text check (length(url) <= 300 and url ~ '^https://'),
  white text not null check (length(white) <= 200),
  black text not null check (length(black) <= 200),
  result text not null check (result in ('1-0', '0-1', '1/2-1/2', '*')),
  played_at timestamptz,
  rated boolean,
  player_side text check (player_side in ('w', 'b')),
  completion text not null check (completion in ('finished', 'study')),
  -- The one canonical copy of the moves, headers and the owner's comments.
  pgn text not null check (length(pgn) between 1 and 200000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner, local_id),
  unique (id, owner)
);
create index games_owner_played on public.games (owner, played_at desc nulls last, id);

create table public.analyses (
  game_id uuid primary key,
  owner uuid not null default auth.uid(),
  profile text not null check (profile in ('quick', 'standard')),
  engine_build text not null check (length(engine_build) <= 100),
  eval_version text not null check (length(eval_version) <= 20),
  status text not null check (status in ('complete', 'partial')),
  -- Results computed in a visitor's browser cannot be trusted as verified. No client role may write this column.
  provenance text not null default 'browser' check (provenance in ('browser', 'verified')),
  -- One short tuple per position plus the verified lines at key moves. Labels and text are rebuilt from these.
  positions jsonb not null check (jsonb_typeof(positions) = 'array' and pg_column_size(positions) <= 200000),
  key_lines jsonb not null default '[]' check (jsonb_typeof(key_lines) = 'array' and pg_column_size(key_lines) <= 100000),
  updated_at timestamptz not null default now(),
  foreign key (game_id, owner) references public.games (id, owner) on delete cascade
);
create index analyses_owner on public.analyses (owner);

create table public.puzzles (
  owner uuid not null default auth.uid(),
  id text not null check (length(id) <= 100),
  game_id uuid not null,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 20000),
  created_at timestamptz not null default now(),
  primary key (owner, id),
  foreign key (game_id, owner) references public.games (id, owner) on delete cascade
);
create index puzzles_game on public.puzzles (game_id, owner);

create table public.attempts (
  owner uuid not null default auth.uid(),
  id text not null check (length(id) <= 100),
  puzzle_id text not null,
  at timestamptz not null,
  outcome text not null check (outcome in ('first-try', 'with-help', 'failed')),
  hints smallint not null check (hints between 0 and 100),
  tries smallint not null check (tries between 0 and 1000),
  primary key (owner, id),
  foreign key (owner, puzzle_id) references public.puzzles (owner, id) on delete cascade
);
create index attempts_puzzle on public.attempts (owner, puzzle_id);

create table public.schedules (
  owner uuid not null default auth.uid(),
  puzzle_id text not null,
  stage smallint not null check (stage between 0 and 20),
  due date not null,
  last_attempt_id text not null check (length(last_attempt_id) <= 100),
  last_at timestamptz not null,
  primary key (owner, puzzle_id),
  foreign key (owner, puzzle_id) references public.puzzles (owner, id) on delete cascade
);

-- Public usernames a person follows. Unverified unless the server confirmed it through the provider.
create table public.players (
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider in ('chesscom', 'lichess')),
  username text not null check (username ~ '^[A-Za-z0-9_-]{2,30}$'),
  verified_at timestamptz,
  added_at timestamptz not null default now()
);
create unique index players_identity on public.players (owner, provider, lower(username));

create table public.shares (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid(),
  game_id uuid not null,
  -- SHA-256 of a 256-bit token. The token itself is never stored.
  token_digest text not null unique check (token_digest ~ '^[0-9a-f]{64}$'),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) <= 300000),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  foreign key (game_id, owner) references public.games (id, owner) on delete cascade
);
create index shares_owner on public.shares (owner, created_at desc);
create index shares_game on public.shares (game_id, owner);

-- Row level security: an owner sees and changes only their own rows. Anonymous visitors have no table access at all.
do $$
declare t text;
begin
  foreach t in array array['games', 'analyses', 'puzzles', 'attempts', 'schedules', 'players', 'shares'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy owner_select on public.%I for select to authenticated using (owner = (select auth.uid()))', t);
    execute format('create policy owner_insert on public.%I for insert to authenticated with check (owner = (select auth.uid()))', t);
    execute format('create policy owner_update on public.%I for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()))', t);
    execute format('create policy owner_delete on public.%I for delete to authenticated using (owner = (select auth.uid()))', t);
    execute format('grant select, delete on public.%I to authenticated', t);
  end loop;
end $$;

grant insert (local_id, source, external_id, url, white, black, result, played_at, rated, player_side, completion, pgn, updated_at),
      update (url, white, black, result, played_at, rated, player_side, completion, pgn, updated_at) on public.games to authenticated;
grant insert (game_id, profile, engine_build, eval_version, status, positions, key_lines, updated_at),
      update (profile, engine_build, eval_version, status, positions, key_lines, updated_at) on public.analyses to authenticated;
grant insert (id, game_id, data), update (data) on public.puzzles to authenticated;
grant insert (id, puzzle_id, at, outcome, hints, tries) on public.attempts to authenticated;
grant insert (puzzle_id, stage, due, last_attempt_id, last_at), update (stage, due, last_attempt_id, last_at) on public.schedules to authenticated;
grant insert (provider, username) on public.players to authenticated;
grant insert (game_id, token_digest, snapshot, expires_at), update (expires_at, revoked_at) on public.shares to authenticated;

-- Keeps one account from filling the free database. Raise it together with the capacity notes in docs/OPERATIONS.md.
create function public.enforce_game_quota() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (select count(*) from public.games where owner = new.owner) >= 1000 then
    raise exception 'game_quota_reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_game_quota() from public, anon, authenticated;
create trigger games_quota before insert on public.games for each row execute function public.enforce_game_quota();

-- Saves a game with its analysis and training in one transaction. Running it twice gives the same rows.
create function public.save_game(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  g jsonb := p -> 'game';
  a jsonb := p -> 'analysis';
  saved uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  -- Updating first means saving again never touches the quota.
  update public.games set
    url = g ->> 'url', white = g ->> 'white', black = g ->> 'black', result = g ->> 'result',
    played_at = (g ->> 'played_at')::timestamptz, rated = (g ->> 'rated')::boolean, player_side = g ->> 'player_side',
    completion = g ->> 'completion', pgn = g ->> 'pgn', updated_at = now()
  where owner = (select auth.uid()) and local_id = g ->> 'local_id'
  returning id into saved;

  if saved is null then
    insert into public.games (local_id, source, external_id, url, white, black, result, played_at, rated, player_side, completion, pgn)
    values (g ->> 'local_id', g ->> 'source', g ->> 'external_id', g ->> 'url', g ->> 'white', g ->> 'black', g ->> 'result',
            (g ->> 'played_at')::timestamptz, (g ->> 'rated')::boolean, g ->> 'player_side', g ->> 'completion', g ->> 'pgn')
    on conflict (owner, local_id) do update set updated_at = now()
    returning id into saved;
  end if;

  if a is not null and jsonb_typeof(a) = 'object' then
    insert into public.analyses (game_id, profile, engine_build, eval_version, status, positions, key_lines)
    values (saved, a ->> 'profile', a ->> 'engine_build', a ->> 'eval_version', a ->> 'status', a -> 'positions', a -> 'key_lines')
    on conflict (game_id) do update set
      profile = excluded.profile, engine_build = excluded.engine_build, eval_version = excluded.eval_version,
      status = excluded.status, positions = excluded.positions, key_lines = excluded.key_lines, updated_at = now();
  end if;

  insert into public.puzzles (id, game_id, data)
  select x ->> 'id', saved, x from jsonb_array_elements(coalesce(p -> 'puzzles', '[]')) x
  on conflict (owner, id) do update set data = excluded.data;

  insert into public.attempts (id, puzzle_id, at, outcome, hints, tries)
  select x ->> 'id', x ->> 'puzzleId', (x ->> 'at')::timestamptz, x ->> 'outcome', (x ->> 'hints')::smallint, (x ->> 'tries')::smallint
  from jsonb_array_elements(coalesce(p -> 'attempts', '[]')) x
  on conflict (owner, id) do nothing;

  -- An older device must not move a schedule backwards.
  insert into public.schedules (puzzle_id, stage, due, last_attempt_id, last_at)
  select x ->> 'puzzleId', (x ->> 'stage')::smallint, (x ->> 'due')::date, x ->> 'lastAttemptId', (x ->> 'lastAt')::timestamptz
  from jsonb_array_elements(coalesce(p -> 'schedules', '[]')) x
  on conflict (owner, puzzle_id) do update set
    stage = excluded.stage, due = excluded.due, last_attempt_id = excluded.last_attempt_id, last_at = excluded.last_at
  where excluded.last_at > public.schedules.last_at;

  return saved;
end $$;

-- The only thing an anonymous visitor can read: one sanitized snapshot, by presenting its token.
create function public.get_shared_report(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select s.snapshot from public.shares s
  where length(p_token) between 40 and 64
    and s.token_digest = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and s.revoked_at is null
    and (s.expires_at is null or s.expires_at > now())
$$;

-- Deleting the auth user removes every owned row through the foreign keys.
create function public.delete_own_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  delete from auth.users where id = (select auth.uid());
end $$;

revoke execute on function public.save_game(jsonb), public.get_shared_report(text), public.delete_own_account() from public, anon, authenticated;
grant execute on function public.save_game(jsonb), public.delete_own_account() to authenticated;
grant execute on function public.get_shared_report(text) to anon, authenticated;
