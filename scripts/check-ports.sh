#!/usr/bin/env bash
# Checks the ports in supabase/config.jsonc before `supabase start`, and names whatever is using one of them.
#
# The Supabase defaults (54320 to 54324) lie in the range Linux gives to outgoing connections. Installing packages and pulling
# images opens hundreds of those, and any of them can hold 54322 just when PostgreSQL wants it. That fits run 52804675021
# ("address already in use" on a fresh machine). The ports here must stay below that range, where this cannot happen.
set -euo pipefail
ports=$(grep -oE '"(shadow_)?port": *[0-9]+' supabase/config.jsonc | grep -oE '[0-9]+$' | sort -un)
read -r first last < /proc/sys/net/ipv4/ip_local_port_range
failed=0
for port in $ports; do
  if [ "$port" -ge "$first" ] && [ "$port" -le "$last" ]; then
    echo "Port $port is inside $first-$last, which this machine gives to outgoing connections"; failed=1
  fi
  # Closed connections that are only timing out do not block a port.
  users=$(sudo ss -Htanp exclude time-wait "sport = :$port")
  if [ -n "$users" ]; then
    echo "Port $port is in use:"; echo "$users"; docker ps --filter "publish=$port" --format '  container {{.Names}} ({{.Image}})'; failed=1
  fi
done
[ "$failed" -eq 0 ] && echo "::notice title=Ports::$(echo $ports) are free and outside $first-$last"
exit "$failed"
