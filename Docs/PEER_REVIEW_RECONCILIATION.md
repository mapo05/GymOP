# Peer-review findings reconciliation

The review PDF describes 22 cases. This file explains the intended disposition for the updated prototype; automated/local or hosted results must be verified separately.

| Test | Finding | Disposition |
|---|---|---|
| 01 | Bundled CSV scoring and strict >12 threshold | Regression test; expected score formula retained. |
| 02 | One zero-use observation | Valid zero people/zero minutes; no recommendation. |
| 03 | Minutes with zero people | Rejected. |
| 04 | 600 minutes for one bench in a 3-hour slot | Clarified units: total minutes are person-minutes. With 100 people, this is 6 minutes/person—not 600 clock-occupancy minutes. This is not inherently impossible; the app cannot infer concurrency/wait time. |
| 05 | 20 people with zero minutes | Rejected so no zero score is calculated from contradictory duration data. |
| 06 | Equipment outage within week | Optional `number available` supports owned vs operational units changing by day. |
| 07 | Duplicate rows differing by case/spacing | Rejected; common plural aliases are canonicalized before duplicate checks. |
| 08 | Friday grouping | Friday is weekday; Saturday/Sunday weekend. Combined weighting is 5:2. |
| 09 | Four-week view with six-week-separated uploads | Calendar window relative to latest upload; older date excluded. |
| 10 | Recent upload for another machine hides old machine data | Staleness is calculated and displayed per equipment/time result. |
| 11 | Inventory changes across weeks | Owned and available counts show the latest observation for the selected result; demand is averaged. |
| 12 | Future week | Rejected at upload. |
| 13 | Member ID column | Rejected as personal data. |
| 14 | Instruction-like equipment label | Treated as inert data, not an instruction. |
| 15 | Duplicate week replacement | Existing 409 confirmation flow retained. |
| 16 | Exactly 12 points | Not backed up; threshold remains strictly greater than 12. |
| 17 | `Weekday` summary row | Rejected; file requires a named day for each observation. |
| 18 | XLSX sample | Same optional fields supported in Excel and CSV. |
| 19 | Case variants | Grouped by normalized name. |
| 20 | Floor-plan upload and placement | Existing workflow retained. |
| 21 | Closure recorded as zero | Optional `closed=true` excludes closure rows from averages. |
| 22 | Treadmill/Treadmills alias | Common tested plural alias canonicalized. Other synonyms are not guessed. |

## Important interpretation

The peer review's Test 04 assumes `total minutes` is machine clock-occupancy minutes. The prototype's formula and upload guide define it as aggregated person-minutes. The example 600/100 is 6 minutes per person, so a 180-minute cap on the aggregate would be mathematically incorrect. GymOP still cannot infer queues, concurrent use, or actual waiting time from the aggregate data; recommendations are only rule-based utilization prompts.

## Not a release certification

The source peer-review PDF reports that its 26 packaged tests passed and that the reviewers did not click through browser screens or test hosted storage. This reconciliation does not replace running those tests, a browser walkthrough, a production build, or live Supabase checks.

## Later shared-Supabase authentication update

The original security limitation recorded in the historical update below has
since been addressed in the current implementation: users authenticate
individually, gym access is assigned through trusted membership rows, and API,
database RLS, and private Storage authorization enforce gym boundaries. See
`Docs/requirements.md` and `Docs/SECURITY_SPEC.md` for the precise role model
and remaining gaps. Live hosted Supabase verification is still required; this
change does not certify the hosted project or complete the original operator
gym lifecycle requirements.


### Additional second-pass check

Future dates are filtered again in analytics and the results API, so legacy or manually inserted records cannot influence the results window even if they bypass upload validation. The API also surfaces a warning for those excluded records.
