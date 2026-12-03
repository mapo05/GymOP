# GymOP — Gym equipment utilization decision support

GymOP accepts weekly CSV/XLSX gym equipment observations, validates the data, calculates utilization-based congestion scores by equipment/time band, and presents cautious rule-based capacity review prompts with a floor-plan view.

## Run locally

1. Use Node.js 20.9 or newer.
2. In the project folder, run `npm ci` (uses the committed lockfile).
3. Run `npm run dev`.
4. Open <http://localhost:3000>.
5. Enter a gym label and upload `test-upload-week.csv`.

In development, uploads, settings, and floor plans are saved under `.gymop-data` when no cloud storage is configured. Production deployments require Supabase or Vercel Blob; they never fall back to local disk. See [SUPABASE_SETUP.md](./SUPABASE_SETUP.md) for Supabase configuration.

## What the prototype does

- Accepts CSV and XLSX weekly aggregate data.
- Validates required fields, optional operational-availability/closure fields, dates, numeric values, duplicate observations, and privacy-related extra columns.
- Rejects contradictory people/minutes observations and warns about unusually high average minutes/person.
- Warns about missing day/time observations and incomplete weekly uploads.
- Normalizes equipment-label whitespace, case, and a limited set of common plural aliases.
- Uses Monday–Friday as weekday and Saturday–Sunday as weekend.
- Calculates scores and rankings by time band and weekday/weekend grouping.
- Selects 1, 4, or 12 calendar weeks relative to the latest upload. Missing weekly uploads are shown as gaps and are not treated as zero.
- Shows the exact reporting-week dates contributing to each equipment/time score, with stale flags calculated per result.
- Averages demand over the selected period but uses the latest observed owned/available inventory for the result.
- Excludes explicit closure rows from utilization averages; zero available units are marked unavailable and not scored.
- Supports per-equipment limits and floor-plan uploads/placement.

## Scoring

The five time bands use 3, 3, 4, 3, and 3 hours respectively. Combined weekday/weekend results weight daily averages by 5:2. `total minutes` is aggregate person-minutes; minutes/person = total minutes ÷ total people. Points = (minutes/person ÷ 5) × people/hour ÷ machines available. A result is backed up only when points exceed the configured limit (default 12). Letter grades are relative to that limit: E (Empty) at 15% or less, C above 15% and below 50%, B from 50% to below 75%, A from 75% through 100%, and F above 100%. The Past Month Report charts weekly points for each time band across the four calendar weeks ending with the latest upload. The estimated additional capacity is a rule-based calculation, not a purchase order. It should be interpreted alongside maintenance and local conditions.

The data does not measure queues, wait times, concurrency, or actual demand for a machine that was unavailable. These scores are decision support, not a claim about observed wait time.

## Limitations and security

- Data are manually collected or simulated; no video, camera, or computer-vision functionality is part of the current workflow.
- The schema does not capture exact queue lengths, wait times, or all contextual factors. Closures and unavailable equipment can be marked, but the observations still need to be supplied by the manager.
- A gym name is only a label, not authentication. Anyone who knows a gym name can view or change that gym's data. The API currently has no manager sign-in or server-side authorization. Do not use real/member data or deploy for untrusted users without implementing and testing authentication/authorization.
- Supabase persistence is implemented, but live end-to-end verification must be performed in the configured project.

## Checks

- `npm test` runs automated tests.
- `npm run build` performs the production build and TypeScript checks.

## Supabase

See `SUPABASE_SETUP.md`. Keep credentials server-only; never commit `.env.local` or expose the service-role key in browser code.
