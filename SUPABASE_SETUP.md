# Supabase setup for GymOP

## 1. Apply the database and storage migration

In the Supabase Dashboard, open your GymOP project, then go to **SQL Editor**.
Create a new query, paste the contents of
`supabase/migrations/20261120000100_gymop_persistence.sql`, and run it.

This creates:
- `gyms`: stable gym identifiers based on normalized gym names
- `weekly_uploads`: one JSONB upload per gym and week
- `gym_settings`: the existing limits, placements, floor-plan flag, and event history
- a private `floor-plans` Storage bucket, accepting sanitized PNG images

## 2. Configure the application environment

Create a `.env.local` file in the project root (there is no committed secrets template). Add:

```env
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_SECRET_KEY
```

Replace the placeholder values with:
- `SUPABASE_URL`: the Project URL from Supabase Project Settings -> API
- `SUPABASE_SERVICE_ROLE_KEY`: the server-only secret/service-role key from the API Keys page

Do not prefix either variable with `NEXT_PUBLIC_`. Never commit `.env.local`,
paste the secret into Copilot, or expose it in client-side code. The existing
`.gitignore` ignores `.env*`.

Supabase is the required storage backend. The application refuses persistence
operations when either variable is missing; it does not fall back to local
files or Vercel Blob.

## 3. Run and verify locally

Install the existing locked dependencies with `npm ci`, then run:
- `npm test`
- `npm run build`

Start the application with `npm run dev`. Use made-up gym names and test data.
Upload a week, reload the page, and confirm the saved week remains available.
Also test a limit change, a machine placement, and a floor-plan upload/reload.

## Important security limitation

The current API routes accept a gym name supplied by the browser and do not
authenticate a manager or prove gym membership. The service-role key bypasses
Row Level Security. The migration deliberately creates no public RLS or Storage
policies, but server routes using the service-role key can still access records
for any gym name they are given.

Therefore this persistence integration is a development/midpoint milestone,
not a production-ready multi-gym security boundary. Do not store real gym data
or deploy for untrusted users until server-side authentication and authorization
derive the gym identity from a trusted session. That is the separate password/
authentication priority.


## 4. Persistence verification checklist

Use a made-up gym name and test data only. Run this checklist after configuring environment variables in your local `.env.local` (never share the secret key).

- [ ] Upload a valid week; verify the upload is returned in the saved-week list.
- [ ] Refresh/restart the app and verify the saved week and results remain available.
- [ ] Upload the same week without choosing replacement; expect a duplicate-week confirmation.
- [ ] Confirm replacement updates that week rather than creating a second record.
- [ ] Change a limit; refresh and confirm it persists.
- [ ] Upload a floor plan; refresh and confirm the image is retrievable.
- [ ] Place a machine; refresh and confirm its position persists.
- [ ] Try a bad file and confirm it is rejected without saving partial weekly data.
- [ ] Confirm storage/API failures produce a clear error or partial-success warning.

This checklist cannot be marked complete based on code review alone. It requires a live test against the configured Supabase project.

Existing data saved in a local `.gymop-data` folder is not migrated automatically.
Keep a backup and migrate it separately after Supabase is configured if it needs
to be retained.
