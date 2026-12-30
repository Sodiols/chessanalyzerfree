#!/usr/bin/env bash
# Lints every schema this project owns, and proves that the lint still catches errors there.
#
# The extensions schema is left out because Supabase owns it. Its function extensions.apply_pg_net_grants() creates
# extensions.grant_pg_net_api_access() while it runs, so a static check reports 42883 on every fresh database. See
# migration 20261106000000_pg_net_grants_as_postgres.sql in supabase/postgres.
set -euo pipefail
lint() { supabase db lint --schema public,private --level warning --fail-on error; }
sql() { psql "$STACK_DB_URL" -v ON_ERROR_STOP=1 -qAt -c "$1"; }

owned=$(sql "select string_agg(nspname, ',' order by nspname) from pg_namespace n where pg_get_userbyid(nspowner) in ('postgres', 'pg_database_owner') and nspname !~ '^(pg_|information_schema)' and exists (select from pg_proc p where p.pronamespace = n.oid and pg_get_userbyid(p.proowner) = 'postgres')")
echo "Schemas with functions owned by this project: $owned"
managed=$(sql "select pg_get_userbyid(proowner) from pg_proc where oid = to_regprocedure('extensions.apply_pg_net_grants()')")
echo "::notice title=Excluded function::extensions.apply_pg_net_grants() is owned by '${managed:-absent}', this project's functions by 'postgres'"
if [ "$managed" = "postgres" ]; then echo "The excluded function belongs to this project"; exit 1; fi

lint
for schema in public private; do
  sql "create function $schema.lint_canary() returns void language plpgsql as 'begin perform $schema.does_not_exist(); end'"
  if lint > /tmp/canary.log 2>&1; then echo "Lint did not notice a broken function in $schema"; cat /tmp/canary.log; exit 1; fi
  grep -q "lint_canary" /tmp/canary.log || { echo "Lint failed for another reason"; cat /tmp/canary.log; exit 1; }
  sql "drop function $schema.lint_canary()"
  echo "Lint catches a broken function in $schema"
done
