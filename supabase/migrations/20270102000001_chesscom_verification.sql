-- The server can now confirm Chess.com names as well, after it has seen a code in the public profile.
-- The provider is the last argument with a default, so a server that still runs the older code keeps working.
drop function public.mark_player_verified(uuid, text);

create function public.mark_player_verified(p_owner uuid, p_username text, p_provider text default 'lichess') returns void
language sql security definer set search_path = '' as $$
  insert into public.players (owner, provider, username, verified_at) values (p_owner, p_provider, p_username, now())
  on conflict (owner, provider, lower(username)) do update set username = excluded.username, verified_at = excluded.verified_at
$$;
revoke execute on function public.mark_player_verified(uuid, text, text) from public, anon, authenticated;
grant execute on function public.mark_player_verified(uuid, text, text) to service_role;
