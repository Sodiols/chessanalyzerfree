-- PROPOSAL, NOT A MIGRATION. Nothing runs this file, and no hosted database has this table.
-- It is the table that src/features/studio/library/cloud.ts expects. To use it, copy it into supabase/migrations under a new name,
-- add the table to the lists in tests/db and tests/stack, and follow OPERATIONS.md. tests/db/studio-cloud.test.ts checks it on PGlite.

create table public.positions (
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 80),
  record jsonb not null check (jsonb_typeof(record) = 'object' and pg_column_size(record) <= 200000),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);
alter table public.positions enable row level security;
revoke all on public.positions from anon, authenticated;
grant select, delete on public.positions to authenticated;
grant insert (id, record, updated_at), update (id, record, updated_at) on public.positions to authenticated;
create policy positions_own on public.positions for all to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

-- At 500 rows of at most 200 KB, one account can hold 100 MB. Lower this before opening it to many people on the free plan.
create function private.limit_positions() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and (select count(*) from public.positions where owner = (select auth.uid())) > 500 then
    raise exception 'storage_quota_reached' using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger positions_limit after insert on public.positions for each statement execute function private.limit_positions();
