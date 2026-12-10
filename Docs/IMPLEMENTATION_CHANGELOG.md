# GymOP implementation update — second review

Changes were made against the uploaded project ZIP. The current GitHub branch was not fetched or verified; compare/apply these changes carefully if the repository has newer edits.

> **Later implementation note:** The shared-Supabase authentication work described below is newer than the update summarized in this file. The earlier security status and verification limitations remain historical context; see the latest security amendment and current test results in the project documentation and repository.

## Peer-review regression fixes

- Reporting weeks must begin Monday and cannot be future-dated.
- Positive people with zero minutes are rejected to prevent a zero utilization score from being shown for contradictory duration data. Closed rows must contain zero people/minutes and zero available units.
- `total minutes` is documented and treated as aggregate person-minutes. A peer-review example of 600 minutes / 100 people equals 6 minutes/person and is not inherently impossible. This is not machine clock-occupancy; the app cannot infer concurrency or wait time.
- Added optional `number available` and `closed` columns. Operational count can vary within the week; the score uses the latest observed available count, and unavailable results are not scored or recommended for purchase.
- Explicit closed observations are excluded from averages.
- Weekday is Monday–Friday; weekend is Saturday–Sunday; combined view weights daily averages 5:2. Analytics recalculates category from the day label so older uploads are not stuck with the old Friday/weekend category.
- Common tested plural aliases are canonicalized, including Treadmill(s), Bike(s), Bench(es), Squat Rack(s), Cable Machine(s), Rowing Machine(s), and Leg Press(es).
- Multi-week windowing uses calendar windows relative to the latest uploaded week; results outside the window are excluded.
- Exact contributing week dates are displayed per result; stale warnings are calculated per equipment/time result rather than based only on the gym's newest upload.
- Owned and available inventory are displayed separately; the score uses latest observed available units.
- Existing saved limit and floor-plan placement keys are normalized when results are returned, helping preserve aliases saved before this cleanup.

## Functional integrity

- Existing CSV/XLSX upload schema remains backward-compatible: the two new columns are optional, and missing availability defaults to owned.
- Updated CSV and XLSX sample files match exactly, contain 105 observations, and validate without errors or warnings.
- The original required-column, privacy/formula/duplicate/file-size/row-count checks remain.
- Supabase storage schema is unchanged because weekly upload objects are stored in the JSON upload payload; no SQL migration is needed for these optional row properties.
- Activity-log partial-save behavior from the previous review is retained.

## Security and scope limitations

- Footage audit found no active footage processing code or video dependencies; no deletion was warranted.
- Authentication/authorization is not implemented. A gym name is not a security boundary, and API routes allow a caller to access a gym by name. Do not use real/member data or expose this prototype to untrusted users until authorization is implemented and tested.
- The service-role key remains server-only, but it bypasses Supabase RLS.

## Verification performed

- TypeScript syntax parsing: 18 TypeScript/TSX files, no syntax diagnostics.
- A semantic TypeScript check was run with temporary ambient stubs because dependencies/types could not be installed; it passed. This is not a substitute for checking with the actual package types.
- Focused runtime smoke assertions passed for validation contradictions, future dates, aliases, weekday grouping, exact threshold, closure exclusion, availability, unavailable status, calendar windows, and per-result staleness.
- CSV and XLSX sample data were inspected and independently validated: 105 rows each, no validation errors/warnings, and matching data; both generated 15 result groups with 7 above-limit results in the same test settings.
- `npm ci` timed out during dependency retrieval. `npm test` and `npm run build` therefore could not be run with the actual project dependencies.
- Live Supabase verification remains unperformed and requires the configured project and private credentials.


### Second-pass robustness review

- Results calculations and the results API now independently exclude future-dated legacy uploads, even if they bypassed current upload validation. Such stored uploads are surfaced as data warnings instead of anchoring the selected reporting window.
- Added a regression test for future-dated legacy rows.
- This is a defensive check against old data, schema drift, and bypassed validation; it does not replace upload validation.

## Shared-Supabase authentication implementation

- Added individual Supabase Auth sign-in/sign-out, authorized gym listing, admin/member memberships, per-route session and role checks, scoped Supabase storage access, RLS, and private floor-plan Storage policies.
- Added the additive migration `20261210000100_secure_gym_memberships.sql`; it does not assign existing users or delete existing data. The first gym administrator and memberships require trusted operator provisioning.
- Kept existing CSV/XLSX processing, week replacement, analytics, settings, activity, broken-equipment, placement, and floor-plan flows behind the authorization boundary.
- Supersedes the earlier "authentication/authorization is not implemented" and service-role-key status above. The app expects the project URL and publishable key, not the service-role key.
- Automated application tests and live Supabase verification are separate: the latter still requires applying the migration and testing the actual project's RLS and Storage policies.
