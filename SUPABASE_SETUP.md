# Shared Supabase setup for GymOP

GymOP uses one shared Supabase project for authenticated users, gym memberships,
weekly uploads, settings, activity history, and private floor plans. Users sign
in to GymOP with their own account; they do not enter Supabase project
credentials. The application uses the project URL and publishable key with
Supabase Auth, and database access is constrained by membership and Row Level
Security (RLS). Do not configure or expose a service-role key to the application.

## 1. Configure the shared Supabase project

Use the existing GymOP Supabase project. In **Project Settings → API** obtain
the Project URL and publishable key (legacy projects may label the latter
`anon`). These values are used by the app server for Supabase Auth and do not
bypass RLS.

In **Authentication → Providers**, enable email/password sign-in and disable
public sign-ups. Configure the minimum password length to at least 12
characters and review Supabase Auth's rate limits for the project's expected
traffic. GymOP has no public registration or password-reset UI; a trusted
operator creates accounts and assigns memberships.

In **Authentication → URL Configuration**, set the production Site URL to the
deployed GymOP origin and add local/deployment origins to the allowed redirect
URLs as appropriate. Serve the deployed app only over HTTPS.

## 2. Apply migrations without changing existing data

Apply migrations in order:

1. `supabase/migrations/20261120000100_gymop_persistence.sql` creates the
   existing gyms, weekly uploads, settings, and private floor-plans bucket.
   Apply it only if the existing persistence schema has not already been
   installed.
2. `supabase/migrations/20261210000100_secure_gym_memberships.sql` adds the
   membership table and RLS/Storage policies. This is additive: it does not
   assign memberships or delete existing gyms, uploads, settings, activity, or
   floor-plan objects.

Use your normal reviewed migration workflow (Supabase CLI or SQL Editor). Do
not edit or re-run a migration that has already been applied as a way to
change its schema. The original migration's comments describe the previous
service-role integration; the new migration replaces that access model for the
current app. The second migration is not considered deployed until it has been
applied and verified in the shared project.

## 3. Provision the first administrator and existing gyms

Only a trusted project operator should perform these steps:

1. In **Authentication → Users**, create the first user with the operator's
   work email and a strong unique password. Confirm the account as required by
   your organization's email policy. Do not share passwords in source control,
   chat, or application logs.
2. Find the existing gym's UUID in **Table Editor → gyms**. Do not use the gym
   name as an authorization credential. Existing gyms have no memberships
   until assigned.
3. In **SQL Editor**, substitute the account email and exact gym UUID in this
   statement, then run it as a trusted database operator:

   ```sql
   insert into public.gym_memberships (gym_id, user_id, role)
   select g.id, u.id, 'admin'
   from public.gyms as g
   join auth.users as u on lower(u.email) = lower('ADMIN_EMAIL')
   where g.id = 'EXISTING_GYM_UUID'
   on conflict (gym_id, user_id)
   do update set role = excluded.role;
   ```

4. Verify one membership row exists for the intended user and gym, then sign in
   to GymOP. Repeat with `role = 'member'` for a read-only user or for each
   additional authorized gym/user pair.

The application does not create gyms or memberships on sign-in, and ordinary
users cannot insert or change membership rows. For a new gym, a trusted
operator must first create its `gyms` row through an approved administrative
process, then assign memberships. No endpoint currently supports this
provisioning or gym lifecycle workflow.

## 4. Local developer setup

1. Use Node.js 20.9 or newer and `npm ci`.
2. Copy `.env.example` to `.env.local`.
3. Set only these app variables:

   ```env
   SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   SUPABASE_PUBLISHABLE_KEY=YOUR-PROJECT-PUBLISHABLE-KEY
   ```

4. Ask a trusted operator to create your Supabase Auth account and assign you
   to the appropriate gym. Developers should not need a service-role key.
5. Run `npm run dev`, open <http://localhost:3000>, and sign in.

Do not commit `.env.local`. Do not add a service-role key to `.env.example`,
`.env.local`, CI, or deployment configuration. A developer without an
authorized account and membership cannot use the app against shared data.

## 5. Deployment

1. Apply and verify both migrations in the shared Supabase project.
2. Configure `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the deployment
   platform's server environment for production (and preview environments only
   if those deployments should access the shared data).
3. Configure the Supabase Auth Site URL/redirect allow-list and HTTPS.
4. Deploy the application and verify sign-in, gym listing, authorized reads and
   writes, cross-gym denial, and private floor-plan access with separate test
   accounts.

End users do not receive or enter either project setting; they use only their
individual GymOP account. Never configure a service-role key in the application
or rely on service-role access to bypass RLS.

## 6. Verification and known gaps

Automated application checks: `npm test`, `npx tsc --noEmit`, and
`npm run build`. The SQL regression file
`supabase/tests/gym_membership_rls.test.sql` requires a Supabase-compatible
database test environment and must be run separately.

Before release, verify the migration and policies against the actual Supabase
project. The current implementation does not provide user invitations,
password reset, membership management, gym creation/deletion, explicit
idle-session expiry, or app-level sign-in throttling. Configure Supabase Auth
password rules and rate limits, and review `Docs/requirements.md` and
`Docs/SECURITY_SPEC.md` for unimplemented requirements. Do not infer that a
local unit test proves hosted RLS or Storage behavior.

Five-year upload cleanup currently runs when an admin reads uploads; member
reads only hide expired rows. Configure and verify a trusted scheduled cleanup
before relying on retention guarantees.

The current dependency audit still reports two high and five moderate
vulnerabilities in existing transitive spreadsheet/archive dependencies. The
compatible audit update removed the critical finding; the remaining suggested
automatic fix would force an ExcelJS downgrade and risk breaking XLSX support,
so it was not applied. Resolve and re-audit this before release.
