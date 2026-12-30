-- The free database holds 500 MB for everyone. The game limit alone does not protect it: rows may be large, and training
-- and shared reports were not limited. These checks run once per statement, so saving a game costs one check per table.

create function private.enforce_account_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  used bigint;
begin
  -- Maintenance and restores run without a signed-in user.
  if who is null then
    return null;
  end if;

  if tg_table_name = 'attempts' then
    if (select count(*) from public.attempts where owner = who) > 20000 then
      raise exception 'storage_quota_reached' using errcode = 'P0001';
    end if;
    return null;
  elsif tg_table_name = 'players' then
    if (select count(*) from public.players where owner = who) > 20 then
      raise exception 'storage_quota_reached' using errcode = 'P0001';
    end if;
    return null;
  elsif tg_table_name = 'shares' then
    if (select count(*) from public.shares where owner = who) > 200 then
      raise exception 'storage_quota_reached' using errcode = 'P0001';
    end if;
  end if;

  -- Stored (compressed) size of everything that can be large. 1,000 ordinary games with analysis use about 5 MB.
  select coalesce((select sum(pg_column_size(g.pgn)) from public.games g where g.owner = who), 0)
       + coalesce((select sum(pg_column_size(a.positions) + pg_column_size(a.key_lines)) from public.analyses a where a.owner = who), 0)
       + coalesce((select sum(pg_column_size(p.data)) from public.puzzles p where p.owner = who), 0)
       + coalesce((select sum(pg_column_size(s.snapshot)) from public.shares s where s.owner = who), 0)
    into used;
  if used > 25 * 1024 * 1024 then
    raise exception 'storage_quota_reached' using errcode = 'P0001';
  end if;
  return null;
end $$;
revoke execute on function private.enforce_account_limits() from public, anon, authenticated;

create trigger account_limits after insert or update on public.games for each statement execute function private.enforce_account_limits();
create trigger account_limits after insert or update on public.analyses for each statement execute function private.enforce_account_limits();
create trigger account_limits after insert or update on public.puzzles for each statement execute function private.enforce_account_limits();
create trigger account_limits after insert or update on public.shares for each statement execute function private.enforce_account_limits();
create trigger account_limits after insert on public.attempts for each statement execute function private.enforce_account_limits();
create trigger account_limits after insert on public.players for each statement execute function private.enforce_account_limits();
