#!/usr/bin/env bash
# Gate 6b: two real database sessions race to pause billing, then to extend cover.
#
# Each session signs in as the same super admin exactly as the pgTAP helper tests.as_user
# does (role authenticated, aal2 claims), so both call the real security-definer functions.
# Session A takes the lock and holds its transaction open; session B starts 1 second later,
# waits, and must be refused once A commits.
#
# This COMMITS test rows (a user, a merchant, a pause that can never be deleted), so it only
# runs against a disposable database: CI's local Supabase, or the local test database.
# Set PERQLY_DISPOSABLE_DB=yes to confirm. Exits non-zero on any unexpected result.
set -euo pipefail

if [ "${PERQLY_DISPOSABLE_DB:-}" != "yes" ]; then
  echo "Refusing to run: set PERQLY_DISPOSABLE_DB=yes to confirm this is a disposable database." >&2
  exit 2
fi

export PGHOST="${PGHOST:-127.0.0.1}" PGPORT="${PGPORT:-54322}" PGUSER="${PGUSER:-postgres}" PGDATABASE="${PGDATABASE:-postgres}"
export PGPASSWORD="${PGPASSWORD:-postgres}"
case "$PGHOST" in
  127.0.0.1|localhost|/*) ;;
  *) echo "Refusing to run against non-local host $PGHOST" >&2; exit 2 ;;
esac

q() { psql -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

# --- Set-up, committed, as postgres ---------------------------------------------------
admin=$(q -c "insert into auth.users (id, email, raw_user_meta_data)
              values (gen_random_uuid(), 'race-' || gen_random_uuid() || '@perqly.example', '{\"full_name\":\"Race Super\"}')
              returning id;")
q -c "insert into public.platform_staff (user_id, role) values ('$admin', 'super_admin');" >/dev/null
q -c "insert into public.merchants (slug, display_name, category_id, status, created_by)
      values ('race-' || left(md5(random()::text), 10), 'Race Shop', (select id from public.merchant_categories order by slug limit 1), 'approved', '$admin');" >/dev/null
q -c "insert into public.merchant_billing (merchant_id, paid_until)
      select id, now() + interval '20 days' from public.merchants where created_by = '$admin'
      on conflict (merchant_id) do update set paid_until = excluded.paid_until;" >/dev/null
open_before=$(q -c "select count(*) from private.billing_pauses where ended_at is null;")
[ "$open_before" = "0" ] || fail "a pause is already open before the test"
q -c "update public.merchant_payments set status = 'abandoned' where status = 'pending';" >/dev/null
q -c "update private.app_settings set value = '5000'::jsonb where key = 'billing.monthly_fee_pesewas';
      update private.app_settings set value = '1'::jsonb where key = 'billing.enabled';" >/dev/null

as_admin="set role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$admin\",\"role\":\"authenticated\",\"aal\":\"aal2\"}', false);"

# --- Race 1: two sessions pause billing at once ------------------------------------------
a_out=$(mktemp); b_out=$(mktemp)
psql -X -t -A -v ON_ERROR_STOP=1 >"$a_out" 2>&1 <<SQL &
$as_admin
begin;
select 'A_PAUSE=' || public.admin_pause_billing();
select pg_sleep(3);
commit;
SQL
a_pid=$!
sleep 1
psql -X -t -A >"$b_out" 2>&1 <<SQL || true
$as_admin
select 'B_PAUSE=' || public.admin_pause_billing();
SQL
wait "$a_pid" || { cat "$a_out" >&2; fail "session A could not pause billing"; }

pause=$(grep -o 'A_PAUSE=[0-9a-f-]*' "$a_out" | cut -d= -f2)
[ -n "$pause" ] || { cat "$a_out" >&2; fail "session A returned no pause id"; }
grep -q 'pause_open' "$b_out" || { cat "$b_out" >&2; fail "session B was not refused with pause_open"; }
grep -q 'B_PAUSE=' "$b_out" && fail "session B also opened a pause"
open_now=$(q -c "select count(*) from private.billing_pauses where ended_at is null;")
[ "$open_now" = "1" ] || fail "expected exactly one open pause, found $open_now"
echo "pass  pause race: one open pause; session B refused with pause_open"

# --- Race 2: two sessions extend cover for the same pause ---------------------------------
psql -X -t -A -v ON_ERROR_STOP=1 >"$a_out" 2>&1 <<SQL &
$as_admin
begin;
select 'A_EXTENDED=' || public.admin_extend_cover('$pause');
select pg_sleep(3);
commit;
SQL
a_pid=$!
sleep 1
psql -X -t -A >"$b_out" 2>&1 <<SQL || true
$as_admin
select 'B_EXTENDED=' || public.admin_extend_cover('$pause');
SQL
wait "$a_pid" || { cat "$a_out" >&2; fail "session A could not extend cover"; }

grep -q 'A_EXTENDED=' "$a_out" || { cat "$a_out" >&2; fail "session A did not extend"; }
grep -q 'pause_closed' "$b_out" || { cat "$b_out" >&2; fail "session B was not refused with pause_closed"; }
grep -q 'B_EXTENDED=' "$b_out" && fail "session B also extended cover"
dupes=$(q -c "select count(*) - count(distinct merchant_id) from private.cover_extensions where pause_id = '$pause';")
[ "$dupes" = "0" ] || fail "a merchant was extended more than once"
ext=$(q -c "select count(*) from private.cover_extensions where pause_id = '$pause';")
[ "$ext" -ge 1 ] || fail "no merchant was extended"
open_after=$(q -c "select count(*) from private.billing_pauses where ended_at is null;")
[ "$open_after" = "0" ] || fail "the pause is still open"
echo "pass  extend race: one extension per merchant ($ext); session B refused with pause_closed"

rm -f "$a_out" "$b_out"
echo "concurrency tests passed"
