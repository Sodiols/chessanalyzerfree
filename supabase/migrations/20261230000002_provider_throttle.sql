-- Shared limits for provider requests across Vercel instances. Only the server key can use them.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.provider_leases (
  provider text primary key check (provider in ('chesscom', 'lichess')),
  holder uuid,
  expires_at timestamptz not null default '-infinity',
  blocked_until timestamptz not null default '-infinity'
);
insert into private.provider_leases (provider) values ('chesscom'), ('lichess');

create table private.rate_buckets (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (bucket, window_start)
);

-- One conditional update decides the winner, so two instances can never both hold a lease.
create function public.acquire_provider_lease(p_provider text, p_holder uuid, p_seconds integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare wait integer;
begin
  update private.provider_leases set holder = p_holder, expires_at = clock_timestamp() + make_interval(secs => least(greatest(p_seconds, 1), 60))
  where provider = p_provider and expires_at <= clock_timestamp() and blocked_until <= clock_timestamp();
  if found then
    return jsonb_build_object('granted', true, 'retry_after', 0);
  end if;
  select ceil(greatest(0, case when blocked_until > clock_timestamp() then extract(epoch from blocked_until - clock_timestamp()) else 1 end))
    into wait from private.provider_leases where provider = p_provider;
  return jsonb_build_object('granted', false, 'retry_after', coalesce(wait, 60));
end $$;

create function public.release_provider_lease(p_provider text, p_holder uuid) returns void
language sql security definer set search_path = '' as $$
  update private.provider_leases set holder = null, expires_at = '-infinity' where provider = p_provider and holder = p_holder
$$;

create function public.block_provider(p_provider text, p_seconds integer) returns void
language sql security definer set search_path = '' as $$
  update private.provider_leases
  set blocked_until = greatest(blocked_until, clock_timestamp() + make_interval(secs => least(greatest(p_seconds, 60), 3600)))
  where provider = p_provider
$$;

create function public.consume_rate_limit(p_bucket text, p_limit integer, p_seconds integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  span double precision := greatest(p_seconds, 1);
  start_at timestamptz := to_timestamp(floor(extract(epoch from clock_timestamp()) / span) * span);
  total integer;
begin
  insert into private.rate_buckets as b (bucket, window_start) values (left(p_bucket, 64), start_at)
  on conflict (bucket, window_start) do update set hits = b.hits + 1
  returning hits into total;
  if random() < 0.01 then
    delete from private.rate_buckets where window_start < clock_timestamp() - interval '1 hour';
  end if;
  return total <= p_limit;
end $$;

-- Records a username after the server has confirmed it with Lichess.
create function public.mark_player_verified(p_owner uuid, p_username text) returns void
language sql security definer set search_path = '' as $$
  insert into public.players (owner, provider, username, verified_at) values (p_owner, 'lichess', p_username, now())
  on conflict (owner, provider, lower(username)) do update set username = excluded.username, verified_at = excluded.verified_at
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'acquire_provider_lease(text, uuid, integer)', 'release_provider_lease(text, uuid)', 'block_provider(text, integer)',
    'consume_rate_limit(text, integer, integer)', 'mark_player_verified(uuid, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
