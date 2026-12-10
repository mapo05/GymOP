-- GymOP shared-Supabase security migration.
-- Run this entire script at once in Supabase SQL Editor as a database owner.
-- It never creates memberships and does not modify existing GymOP data.
-- Any preflight failure aborts the transaction before migration changes commit.

begin;

do $preflight$
declare
  v_missing text;
  v_policy_conflicts text;
  v_membership_table_exists boolean;
  v_access_function_exists boolean;
  v_migration_policy_count integer;
begin
  v_membership_table_exists := to_regclass('public.gym_memberships') is not null;
  v_access_function_exists := to_regprocedure('public.has_gym_access(uuid,boolean)') is not null;

  select count(*)
    into v_migration_policy_count
  from (values
    ('public'::name, 'gym_memberships'::name, 'gym_memberships_read_self'::name),
    ('public'::name, 'gyms'::name, 'gyms_read_member'::name),
    ('public'::name, 'weekly_uploads'::name, 'weekly_uploads_read_member'::name),
    ('public'::name, 'weekly_uploads'::name, 'weekly_uploads_insert_admin'::name),
    ('public'::name, 'weekly_uploads'::name, 'weekly_uploads_update_admin'::name),
    ('public'::name, 'weekly_uploads'::name, 'weekly_uploads_delete_admin'::name),
    ('public'::name, 'gym_settings'::name, 'gym_settings_read_member'::name),
    ('public'::name, 'gym_settings'::name, 'gym_settings_insert_admin'::name),
    ('public'::name, 'gym_settings'::name, 'gym_settings_update_admin'::name),
    ('public'::name, 'gym_settings'::name, 'gym_settings_delete_admin'::name),
    ('storage'::name, 'objects'::name, 'floor_plans_read_member'::name),
    ('storage'::name, 'objects'::name, 'floor_plans_insert_admin'::name),
    ('storage'::name, 'objects'::name, 'floor_plans_update_admin'::name)
  ) as expected(schemaname, tablename, policyname)
  join pg_policies as existing
    on existing.schemaname = expected.schemaname
   and existing.tablename = expected.tablename
   and existing.policyname = expected.policyname;

  if v_membership_table_exists
    and v_access_function_exists
    and v_migration_policy_count = 13 then
    raise exception
      'The GymOP security migration appears already applied: gym_memberships, has_gym_access(uuid,boolean), and all 13 expected policies exist. Do not rerun; verify the installed definitions and memberships instead.';
  end if;

  if v_membership_table_exists
    or v_access_function_exists
    or v_migration_policy_count > 0 then
    raise exception
      'A partial or inconsistent GymOP security migration state exists (gym_memberships table: %, access function: %, expected policy count: %/13). Stop and inspect the existing objects; no migration changes were applied.',
      v_membership_table_exists,
      v_access_function_exists,
      v_migration_policy_count;
  end if;

  if to_regclass('public.gyms') is null
    or to_regclass('public.weekly_uploads') is null
    or to_regclass('public.gym_settings') is null then
    raise exception
      'GymOP base schema is incomplete. Expected public.gyms, public.weekly_uploads, and public.gym_settings. Do not run the security migration.';
  end if;

  select string_agg(
      format('%I.%I expected %s, found %s',
        expected.table_name,
        expected.column_name,
        expected.data_type,
        coalesce(actual.data_type, 'missing')
      ),
      '; ' order by expected.table_name, expected.column_name
    )
    into v_missing
  from (values
    ('gyms', 'id', 'uuid'),
    ('gyms', 'normalized_name', 'text'),
    ('gyms', 'display_name', 'text'),
    ('gyms', 'created_at', 'timestamp with time zone'),
    ('weekly_uploads', 'id', 'uuid'),
    ('weekly_uploads', 'gym_id', 'uuid'),
    ('weekly_uploads', 'week_start_date', 'date'),
    ('weekly_uploads', 'upload', 'jsonb'),
    ('weekly_uploads', 'uploaded_at', 'timestamp with time zone'),
    ('gym_settings', 'gym_id', 'uuid'),
    ('gym_settings', 'settings', 'jsonb'),
    ('gym_settings', 'updated_at', 'timestamp with time zone')
  ) as expected(table_name, column_name, data_type)
  left join information_schema.columns as actual
    on actual.table_schema = 'public'
   and actual.table_name = expected.table_name
   and actual.column_name = expected.column_name
  where actual.column_name is null
     or actual.data_type <> expected.data_type;

  if v_missing is not null then
    raise exception 'GymOP base schema is incompatible: %', v_missing;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'auth'
      and table_name = 'users'
      and column_name = 'id'
      and data_type = 'uuid'
  ) then
    raise exception 'Supabase Auth schema is missing auth.users.id as a UUID.';
  end if;

  if not exists (
    select 1
    from pg_constraint as c
    where c.contype = 'f'
      and c.conrelid = 'public.weekly_uploads'::regclass
      and c.confrelid = 'public.gyms'::regclass
      and c.convalidated
      and c.conkey = array[(
        select a.attnum
        from pg_attribute as a
        where a.attrelid = 'public.weekly_uploads'::regclass
          and a.attname = 'gym_id'
          and not a.attisdropped
      )]::smallint[]
      and c.confkey = array[(
        select a.attnum
        from pg_attribute as a
        where a.attrelid = 'public.gyms'::regclass
          and a.attname = 'id'
          and not a.attisdropped
      )]::smallint[]
  ) then
    raise exception 'weekly_uploads.gym_id must reference gyms.id. Fix the relationship before applying this migration.';
  end if;

  if not exists (
    select 1
    from pg_constraint as c
    where c.contype = 'f'
      and c.conrelid = 'public.gym_settings'::regclass
      and c.confrelid = 'public.gyms'::regclass
      and c.convalidated
      and c.conkey = array[(
        select a.attnum
        from pg_attribute as a
        where a.attrelid = 'public.gym_settings'::regclass
          and a.attname = 'gym_id'
          and not a.attisdropped
      )]::smallint[]
      and c.confkey = array[(
        select a.attnum
        from pg_attribute as a
        where a.attrelid = 'public.gyms'::regclass
          and a.attname = 'id'
          and not a.attisdropped
      )]::smallint[]
  ) then
    raise exception 'gym_settings.gym_id must reference gyms.id. Fix the relationship before applying this migration.';
  end if;

  if exists (
    select 1
    from public.weekly_uploads as u
    where not exists (select 1 from public.gyms as g where g.id = u.gym_id)
  ) or exists (
    select 1
    from public.gym_settings as s
    where not exists (select 1 from public.gyms as g where g.id = s.gym_id)
  ) then
    raise exception
      'Existing weekly_uploads or gym_settings rows reference a missing gym. Repair these records before applying the security migration.';
  end if;

  if not exists (
    select 1
    from pg_index as i
    cross join lateral (
      select array_agg(a.attname::text order by a.attname::text) as key_columns
      from unnest(i.indkey::smallint[]) with ordinality as k(attnum, ordinality)
      join pg_attribute as a
        on a.attrelid = i.indrelid
       and a.attnum = k.attnum
      where k.ordinality <= i.indnkeyatts
    ) as keys
    where i.indrelid = 'public.weekly_uploads'::regclass
      and i.indisunique
      and i.indisvalid
      and i.indpred is null
      and i.indexprs is null
      and i.indnkeyatts = 2
      and keys.key_columns = array['gym_id', 'week_start_date']::text[]
  ) then
    raise exception
      'weekly_uploads needs a valid unique index or constraint on (gym_id, week_start_date) for existing-week replacement.';
  end if;

  if not exists (
    select 1
    from pg_index as i
    cross join lateral (
      select array_agg(a.attname::text order by a.attname::text) as key_columns
      from unnest(i.indkey::smallint[]) with ordinality as k(attnum, ordinality)
      join pg_attribute as a
        on a.attrelid = i.indrelid
       and a.attnum = k.attnum
      where k.ordinality <= i.indnkeyatts
    ) as keys
    where i.indrelid = 'public.gym_settings'::regclass
      and i.indisunique
      and i.indisvalid
      and i.indpred is null
      and i.indexprs is null
      and i.indnkeyatts = 1
      and keys.key_columns = array['gym_id']::text[]
  ) then
    raise exception 'gym_settings.gym_id needs a valid unique index or primary key for settings upserts.';
  end if;

  if to_regclass('storage.buckets') is null
    or to_regclass('storage.objects') is null then
    raise exception 'Supabase Storage schema is unavailable. Do not apply the security migration.';
  end if;

  if not exists (
    select 1
    from storage.buckets
    where id = 'floor-plans'
      and name = 'floor-plans'
      and public = false
      and file_size_limit >= 10485760
      and allowed_mime_types @> array['image/png']::text[]
  ) then
    raise exception
      'The floor-plans bucket is missing or incompatible. It must be private, allow PNG, and have a file limit of at least 10 MiB. Fix it manually; this script will not alter the bucket.';
  end if;

  if not exists (
    select 1
    from pg_class as c
    where c.oid = 'storage.objects'::regclass
      and c.relrowsecurity
  ) then
    raise exception 'RLS is not enabled on storage.objects; fix the Supabase Storage configuration before applying this migration.';
  end if;

  if exists (
    select 1
    from storage.objects as o
    where o.bucket_id = 'floor-plans'
      and (
        o.name !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/floor-plan\.png$'
        or not exists (
          select 1
          from public.gyms as g
          where g.id::text = split_part(o.name, '/', 1)
        )
      )
  ) then
    raise exception
      'Existing floor-plan objects include a non-GymOP path or a path without a matching gym UUID. The new policies would hide them; migrate or review those objects before proceeding.';
  end if;

  select string_agg(
      format('%I.%I policy %I; roles=%s; command=%s; USING=%s; CHECK=%s',
        p.schemaname,
        p.tablename,
        p.policyname,
        p.roles::text,
        p.cmd,
        coalesce(p.qual, '<none>'),
        coalesce(p.with_check, '<none>')
      ),
      E'\n' order by p.schemaname, p.tablename, p.policyname
    )
    into v_policy_conflicts
  from pg_policies as p
  where (
      (p.schemaname = 'public'
        and p.tablename in ('gyms', 'weekly_uploads', 'gym_settings', 'gym_memberships'))
      or (p.schemaname = 'storage' and p.tablename = 'objects')
    );

  if v_policy_conflicts is not null then
    raise exception E'Existing RLS policies exist on protected GymOP tables or storage.objects:\n%\nNo policy was changed. Review all listed policies. Policies on public GymOP tables must not broaden membership access; Storage policies must be confirmed not to apply to floor-plans. Then rerun.',
      v_policy_conflicts;
  end if;

  raise notice 'Preflight passed: expected base schema, UUID relationships, weekly-upload uniqueness, private PNG bucket, and no existing protected-table/Storage policies. Applying the security migration.';
end
$preflight$;

-- The following is the complete contents of
-- supabase/migrations/20261210000100_secure_gym_memberships.sql.

create table if not exists public.gym_memberships (
  gym_id uuid not null references public.gyms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (gym_id, user_id)
);

create index if not exists gym_memberships_user_idx
  on public.gym_memberships (user_id, gym_id);

create or replace function public.has_gym_access(p_gym_id uuid, p_write boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.gym_memberships membership
    where membership.gym_id = p_gym_id
      and membership.user_id = (select auth.uid())
      and (not p_write or membership.role = 'admin')
  );
$$;

revoke all on function public.has_gym_access(uuid, boolean) from public, anon;
grant execute on function public.has_gym_access(uuid, boolean) to authenticated;

alter table public.gyms enable row level security;
alter table public.weekly_uploads enable row level security;
alter table public.gym_settings enable row level security;
alter table public.gym_memberships enable row level security;

revoke all on table public.gyms, public.weekly_uploads, public.gym_settings, public.gym_memberships
  from anon, authenticated;

grant select on table public.gyms, public.gym_memberships to authenticated;
grant select, insert, update, delete on table public.weekly_uploads, public.gym_settings
  to authenticated;

drop policy if exists gym_memberships_read_self on public.gym_memberships;
create policy gym_memberships_read_self
  on public.gym_memberships for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists gyms_read_member on public.gyms;
create policy gyms_read_member
  on public.gyms for select to authenticated
  using ((select public.has_gym_access(id, false)));

drop policy if exists weekly_uploads_read_member on public.weekly_uploads;
create policy weekly_uploads_read_member
  on public.weekly_uploads for select to authenticated
  using ((select public.has_gym_access(gym_id, false)));

drop policy if exists weekly_uploads_insert_admin on public.weekly_uploads;
create policy weekly_uploads_insert_admin
  on public.weekly_uploads for insert to authenticated
  with check ((select public.has_gym_access(gym_id, true)));

drop policy if exists weekly_uploads_update_admin on public.weekly_uploads;
create policy weekly_uploads_update_admin
  on public.weekly_uploads for update to authenticated
  using ((select public.has_gym_access(gym_id, true)))
  with check ((select public.has_gym_access(gym_id, true)));

drop policy if exists weekly_uploads_delete_admin on public.weekly_uploads;
create policy weekly_uploads_delete_admin
  on public.weekly_uploads for delete to authenticated
  using ((select public.has_gym_access(gym_id, true)));

drop policy if exists gym_settings_read_member on public.gym_settings;
create policy gym_settings_read_member
  on public.gym_settings for select to authenticated
  using ((select public.has_gym_access(gym_id, false)));

drop policy if exists gym_settings_insert_admin on public.gym_settings;
create policy gym_settings_insert_admin
  on public.gym_settings for insert to authenticated
  with check ((select public.has_gym_access(gym_id, true)));

drop policy if exists gym_settings_update_admin on public.gym_settings;
create policy gym_settings_update_admin
  on public.gym_settings for update to authenticated
  using ((select public.has_gym_access(gym_id, true)))
  with check ((select public.has_gym_access(gym_id, true)));

drop policy if exists gym_settings_delete_admin on public.gym_settings;
create policy gym_settings_delete_admin
  on public.gym_settings for delete to authenticated
  using ((select public.has_gym_access(gym_id, true)));

drop policy if exists floor_plans_read_member on storage.objects;
create policy floor_plans_read_member
  on storage.objects for select to authenticated
  using (
    bucket_id = 'floor-plans'
    and case
      when name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/floor-plan\.png$'
        then (select public.has_gym_access(split_part(name, '/', 1)::uuid, false))
      else false
    end
  );

drop policy if exists floor_plans_insert_admin on storage.objects;
create policy floor_plans_insert_admin
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'floor-plans'
    and case
      when name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/floor-plan\.png$'
        then (select public.has_gym_access(split_part(name, '/', 1)::uuid, true))
      else false
    end
  );

drop policy if exists floor_plans_update_admin on storage.objects;
create policy floor_plans_update_admin
  on storage.objects for update to authenticated
  using (
    bucket_id = 'floor-plans'
    and case
      when name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/floor-plan\.png$'
        then (select public.has_gym_access(split_part(name, '/', 1)::uuid, true))
      else false
    end
  )
  with check (
    bucket_id = 'floor-plans'
    and case
      when name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/floor-plan\.png$'
        then (select public.has_gym_access(split_part(name, '/', 1)::uuid, true))
      else false
    end
  );

commit;
