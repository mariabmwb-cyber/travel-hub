-- READ ONLY. Existing Travel Hub project; no tokens, email bodies or row identifiers.
-- Run the entire script in Supabase SQL Editor. No migrations are executed.
BEGIN TRANSACTION READ ONLY;
WITH wanted(name, columns) AS (VALUES
  ('trips', ARRAY['id','user_id','destination','country','dates','status','emoji','color','details','transport_not_needed','accommodation_not_needed']),
  ('bookings', ARRAY['id','user_id','trip_id','booking_type','title','provider','confirmation_number','status','start_at','end_at','departure_location','arrival_location','location','price','currency','notes','source_type','source_item_id','source_url','transport_segment_id','stay_id','updated_at','accommodation_details']),
  ('trip_events', ARRAY['id','user_id','trip_id','title','event_date','start_time','end_time','location','notes','url','source_type']),
  ('gmail_connections', ARRAY['user_id','google_email','encrypted_refresh_token','updated_at']),
  ('gmail_oauth_pending', ARRAY['id','user_id','google_email','encrypted_refresh_token','expires_at']),
  ('gmail_ignored_bookings', ARRAY['user_id','source_item_id','snapshot','created_at'])
), required AS (
  SELECT name AS table_name, unnest(columns) AS column_name FROM wanted
), relations AS (
  SELECT c.* FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN (SELECT name FROM wanted)
), duplicate_groups AS (
  SELECT count(*) AS copies FROM public.bookings
  WHERE source_type = 'gmail' AND source_item_id IS NOT NULL
  GROUP BY user_id, source_item_id HAVING count(*) > 1
)
SELECT jsonb_pretty(jsonb_build_object(
  'missing_tables', (SELECT coalesce(jsonb_agg(name), '[]'::jsonb) FROM wanted
    WHERE to_regclass('public.' || name) IS NULL),
  'missing_required_columns', (SELECT coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    FROM required r WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = r.table_name AND c.column_name = r.column_name)),
  'columns', (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.table_name, c.ordinal_position), '[]'::jsonb)
    FROM (SELECT table_name, ordinal_position, column_name, data_type, udt_name, is_nullable,
                 column_default IS NOT NULL AS has_default
      FROM information_schema.columns WHERE table_schema = 'public'
        AND table_name IN (SELECT name FROM wanted)) c),
  'data_integrity_counts', jsonb_build_object(
    'duplicate_gmail_source_groups', (SELECT count(*) FROM duplicate_groups),
    'extra_duplicate_rows', (SELECT coalesce(sum(copies - 1), 0) FROM duplicate_groups),
    'gmail_bookings_without_owner', (SELECT count(*) FROM public.bookings WHERE source_type = 'gmail' AND user_id IS NULL),
    'bookings_with_missing_or_different_trip_owner', (SELECT count(*) FROM public.bookings b
      LEFT JOIN public.trips t ON t.id = b.trip_id
      WHERE b.trip_id IS NOT NULL AND (t.id IS NULL OR t.user_id IS DISTINCT FROM b.user_id))),
  'relations_and_effective_grants', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'table', c.relname, 'kind', c.relkind, 'rls_enabled', c.relrowsecurity,
    'rls_forced', c.relforcerowsecurity,
    'anon_select', has_table_privilege('anon', c.oid, 'SELECT'),
    'anon_insert', has_table_privilege('anon', c.oid, 'INSERT'),
    'anon_update', has_table_privilege('anon', c.oid, 'UPDATE'),
    'anon_delete', has_table_privilege('anon', c.oid, 'DELETE'),
    'authenticated_select', has_table_privilege('authenticated', c.oid, 'SELECT'),
    'authenticated_insert', has_table_privilege('authenticated', c.oid, 'INSERT'),
    'authenticated_update', has_table_privilege('authenticated', c.oid, 'UPDATE'),
    'authenticated_delete', has_table_privilege('authenticated', c.oid, 'DELETE')
  ) ORDER BY c.relname), '[]'::jsonb) FROM relations c),
  'policies', (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.tablename, p.policyname), '[]'::jsonb)
    FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename IN (SELECT name FROM wanted)),
  'indexes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'table', t.relname, 'index', x.relname, 'unique', i.indisunique,
    'primary', i.indisprimary, 'valid', i.indisvalid, 'ready', i.indisready,
    'definition', pg_get_indexdef(i.indexrelid), 'predicate', pg_get_expr(i.indpred, i.indrelid)
  ) ORDER BY t.relname, x.relname), '[]'::jsonb)
    FROM pg_index i JOIN relations t ON t.oid = i.indrelid
    JOIN pg_class x ON x.oid = i.indexrelid),
  'constraints', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'table', t.relname, 'name', c.conname, 'validated', c.convalidated,
    'definition', pg_get_constraintdef(c.oid)
  ) ORDER BY t.relname, c.conname), '[]'::jsonb)
    FROM pg_constraint c JOIN relations t ON t.oid = c.conrelid),
  'triggers', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'table', c.relname, 'name', t.tgname, 'enabled', t.tgenabled,
    'definition', pg_get_triggerdef(t.oid)
  ) ORDER BY c.relname, t.tgname), '[]'::jsonb)
    FROM pg_trigger t JOIN relations c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal),
  'migration_object_names', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', c.relname, 'kind', c.relkind
  ) ORDER BY c.relname), '[]'::jsonb)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('bookings_import_dedup',
      'bookings_gmail_source_unique', 'gmail_ignored_bookings',
      'gmail_ignored_bookings_pkey', 'gmail_ignored_bookings_user_id_fkey')),
  'service_role_bypasses_rls', (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role')
)) AS preflight_report;
ROLLBACK;
