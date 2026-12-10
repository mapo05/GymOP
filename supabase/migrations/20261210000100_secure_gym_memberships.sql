-- Authenticated GymOP users are linked to individual gyms. No existing gym is
-- assigned to a user by this migration; an operator must provision access.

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
