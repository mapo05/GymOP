begin;

select plan(7);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'admin-a@example.test', 'not-used', now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'member-a@example.test', 'not-used', now()),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'authenticated', 'authenticated', 'admin-b@example.test', 'not-used', now());

insert into public.gyms (id, normalized_name, display_name)
values
  ('11111111-1111-4111-8111-111111111111', 'rls-gym-a', 'RLS Gym A'),
  ('22222222-2222-4222-8222-222222222222', 'rls-gym-b', 'RLS Gym B');

insert into public.gym_memberships (gym_id, user_id, role)
values
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin'),
  ('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'member'),
  ('22222222-2222-4222-8222-222222222222', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'admin');

insert into public.weekly_uploads (gym_id, week_start_date, upload)
values
  ('11111111-1111-4111-8111-111111111111', '2026-12-07', '{"gymName":"RLS Gym A","weekStartDate":"2026-12-07","rows":[],"uploadedAt":"2026-12-10T00:00:00Z"}'),
  ('22222222-2222-4222-8222-222222222222', '2026-12-07', '{"gymName":"RLS Gym B","weekStartDate":"2026-12-07","rows":[],"uploadedAt":"2026-12-10T00:00:00Z"}');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);

select is((select count(*)::integer from public.weekly_uploads), 1, 'admin reads only the gym they belong to');
select ok(public.has_gym_access('11111111-1111-4111-8111-111111111111', true), 'admin has write access to their gym');
select ok(not public.has_gym_access('22222222-2222-4222-8222-222222222222', false), 'admin has no access to another gym');
select throws_ok(
  $$insert into public.gym_memberships (gym_id, user_id, role)
    values ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin')$$,
  '42501',
  null,
  'signed-in users cannot grant themselves another membership'
);

select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}', true);
select is((select count(*)::integer from public.weekly_uploads), 1, 'member can read their gym data');
select throws_ok(
  $$insert into public.weekly_uploads (gym_id, week_start_date, upload)
    values ('11111111-1111-4111-8111-111111111111', '2026-12-14', '{}'::jsonb)$$,
  '42501',
  null,
  'member cannot change gym data'
);

reset role;
set local role anon;
select throws_ok(
  $$select * from public.weekly_uploads$$,
  '42501',
  null,
  'unauthenticated requests cannot read uploads'
);

select * from finish();
rollback;
