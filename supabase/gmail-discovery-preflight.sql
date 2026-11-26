-- READ ONLY: one SELECT, one result row. Run in Supabase SQL Editor.
-- Copy the preflight_report result back for review. No email bodies or tokens are read.
with wanted_tables(table_name) as (
  values ('trips'), ('bookings'), ('gmail_connections'), ('gmail_oauth_pending'), ('gmail_ignored_bookings')
), required_columns(table_name, column_name) as (
  values
    ('trips', 'id'), ('trips', 'user_id'),
    ('bookings', 'id'), ('bookings', 'user_id'), ('bookings', 'trip_id'),
    ('bookings', 'booking_type'), ('bookings', 'title'), ('bookings', 'provider'),
    ('bookings', 'confirmation_number'), ('bookings', 'status'),
    ('bookings', 'start_at'), ('bookings', 'end_at'),
    ('bookings', 'departure_location'), ('bookings', 'arrival_location'),
    ('bookings', 'location'), ('bookings', 'notes'),
    ('bookings', 'source_type'), ('bookings', 'source_item_id'), ('bookings', 'source_url'),
    ('gmail_connections', 'user_id'), ('gmail_connections', 'google_email'),
    ('gmail_connections', 'encrypted_refresh_token'), ('gmail_connections', 'updated_at'),
    ('gmail_oauth_pending', 'id'), ('gmail_oauth_pending', 'user_id'),
    ('gmail_oauth_pending', 'google_email'), ('gmail_oauth_pending', 'encrypted_refresh_token'),
    ('gmail_oauth_pending', 'expires_at')
), duplicate_groups as (
  select user_id, source_item_id, count(*) as copies
  from public.bookings
  where source_type = 'gmail' and source_item_id is not null
  group by user_id, source_item_id having count(*) > 1
), report as (
  select jsonb_build_object(
    'missing_required_columns', (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from required_columns r
      where not exists (
        select 1 from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = r.table_name and c.column_name = r.column_name
      )
    ),
    'columns', (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.table_name, c.ordinal_position), '[]'::jsonb)
      from (
        select table_name, ordinal_position, column_name, data_type, udt_schema, udt_name,
               character_maximum_length, is_nullable, column_default
        from information_schema.columns
        where table_schema = 'public' and table_name in (select table_name from wanted_tables)
      ) c
    ),
    'duplicate_source_groups', (select count(*) from duplicate_groups),
    'extra_duplicate_rows', (select coalesce(sum(copies - 1), 0) from duplicate_groups),
    'gmail_bookings_without_owner', (
      select count(*) from public.bookings where source_type = 'gmail' and user_id is null
    ),
    'bookings_with_missing_or_different_trip_owner', (
      select count(*) from public.bookings b left join public.trips t on t.id = b.trip_id
      where b.trip_id is not null and (t.id is null or t.user_id is distinct from b.user_id)
    ),
    'relations_and_effective_grants', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', c.relname, 'kind', c.relkind, 'rls_enabled', c.relrowsecurity,
        'rls_forced', c.relforcerowsecurity, 'estimated_rows', c.reltuples::bigint,
        'anon_select', has_table_privilege('anon', c.oid, 'SELECT'),
        'anon_insert', has_table_privilege('anon', c.oid, 'INSERT'),
        'anon_update', has_table_privilege('anon', c.oid, 'UPDATE'),
        'anon_delete', has_table_privilege('anon', c.oid, 'DELETE'),
        'authenticated_select', has_table_privilege('authenticated', c.oid, 'SELECT'),
        'authenticated_insert', has_table_privilege('authenticated', c.oid, 'INSERT'),
        'authenticated_update', has_table_privilege('authenticated', c.oid, 'UPDATE'),
        'authenticated_delete', has_table_privilege('authenticated', c.oid, 'DELETE')
      ) order by c.relname), '[]'::jsonb)
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in (select table_name from wanted_tables)
    ),
    'policies', (
      select coalesce(jsonb_agg(to_jsonb(p) order by p.tablename, p.policyname), '[]'::jsonb)
      from pg_policies p where p.schemaname = 'public'
        and p.tablename in (select table_name from wanted_tables)
    ),
    'indexes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'table', t.relname, 'index', x.relname, 'unique', i.indisunique,
        'primary', i.indisprimary, 'valid', i.indisvalid, 'ready', i.indisready,
        'definition', pg_get_indexdef(i.indexrelid),
        'predicate', pg_get_expr(i.indpred, i.indrelid)
      ) order by t.relname, x.relname), '[]'::jsonb)
      from pg_index i join pg_class t on t.oid = i.indrelid
      join pg_class x on x.oid = i.indexrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public' and t.relname in (select table_name from wanted_tables)
    ),
    'migration_object_names', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', c.relname, 'kind', c.relkind, 'owner', pg_get_userbyid(c.relowner)
      )), '[]'::jsonb)
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in (
        'bookings_gmail_source_unique', 'gmail_ignored_bookings',
        'gmail_ignored_bookings_pkey', 'gmail_ignored_bookings_user_id_fkey'
      )
    ),
    'constraints', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'table', t.relname, 'name', c.conname, 'validated', c.convalidated,
        'definition', pg_get_constraintdef(c.oid)
      ) order by t.relname, c.conname), '[]'::jsonb)
      from pg_constraint c join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public' and t.relname in (select table_name from wanted_tables)
    ),
    'triggers', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'table', c.relname, 'name', t.tgname, 'enabled', t.tgenabled,
        'definition', pg_get_triggerdef(t.oid)
      )), '[]'::jsonb)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where not t.tgisinternal and n.nspname = 'public'
        and c.relname in (select table_name from wanted_tables)
    ),
    'service_role_bypasses_rls', (
      select rolbypassrls from pg_roles where rolname = 'service_role'
    )
  ) as body
)
select jsonb_pretty(body) as preflight_report from report;
