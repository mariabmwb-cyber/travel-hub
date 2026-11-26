-- Run the read-only preflight first. Apply as one transaction; reruns preserve data.
begin;
set local lock_timeout = '5s';

-- Fail rather than silently delete historical duplicates. Resolve any reported
-- duplicate source_item_id rows before retrying this migration.
create unique index if not exists bookings_gmail_source_unique
  on public.bookings (user_id, source_item_id)
  where source_type = 'gmail' and source_item_id is not null;

-- IF NOT EXISTS alone would silently accept a conflicting same-name index.
do $$
begin
  if not exists (
    select 1 from pg_index i
    where i.indexrelid = to_regclass('public.bookings_gmail_source_unique')
      and i.indrelid = 'public.bookings'::regclass
      and i.indisunique and i.indisvalid and i.indisready
      and i.indnkeyatts = 2 and i.indnatts = 2
      and pg_get_indexdef(i.indexrelid, 1, true) = 'user_id'
      and pg_get_indexdef(i.indexrelid, 2, true) = 'source_item_id'
      and lower(regexp_replace(
        regexp_replace(pg_get_expr(i.indpred, i.indrelid), '::[a-zA-Z_][a-zA-Z_0-9.]*', '', 'g'),
        '[()[:space:]]', '', 'g')) = 'source_type=''gmail''andsource_item_idisnotnull'
  ) then
    raise exception 'Conflicting bookings_gmail_source_unique index: inspect preflight results; no data has been removed.';
  end if;
end $$;

create table if not exists public.gmail_ignored_bookings (
  user_id uuid not null references auth.users(id) on delete cascade,
  source_item_id text not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, source_item_id)
);
-- A rerun may reuse our table, but must not silently reuse an incompatible one.
do $$
begin
  if (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'gmail_ignored_bookings'
        and is_nullable = 'NO' and (
          (column_name = 'user_id' and udt_name = 'uuid') or
          (column_name = 'source_item_id' and udt_name = 'text') or
          (column_name = 'snapshot' and udt_name = 'jsonb') or
          (column_name = 'created_at' and udt_name = 'timestamptz')
        )) <> 4
    or not exists (
      select 1 from pg_constraint c
      where c.conrelid = 'public.gmail_ignored_bookings'::regclass and c.contype = 'p'
        and pg_get_constraintdef(c.oid) = 'PRIMARY KEY (user_id, source_item_id)'
    )
    or not exists (
      select 1 from pg_constraint c
      where c.conrelid = 'public.gmail_ignored_bookings'::regclass and c.contype = 'f'
        and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c' and c.convalidated
        and pg_get_constraintdef(c.oid) = 'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'
    )
  then
    raise exception 'Conflicting gmail_ignored_bookings table: inspect preflight results; no data has been removed.';
  end if;
end $$;
alter table public.gmail_ignored_bookings enable row level security;
-- Replace only our own policy; transaction prevents any intermediate access gap.
drop policy if exists "Users manage their ignored bookings" on public.gmail_ignored_bookings;
create policy "Users manage their ignored bookings" on public.gmail_ignored_bookings
  for all to authenticated using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
grant select, insert, update, delete on public.gmail_ignored_bookings to authenticated;

commit;
