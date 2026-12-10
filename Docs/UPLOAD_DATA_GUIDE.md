# GymOP weekly upload guide

GymOP accepts one CSV or XLSX upload for one gym and one reporting week. The spreadsheet contains aggregate equipment observations only; do not include member-level or personally identifying data.

You must sign in with a GymOP account that has an `admin` membership for the
selected gym to upload or replace data. A `member` can view authorized gym
information but cannot upload or change it. Gym access is provisioned by a
trusted operator; entering a gym name does not grant access.

## Create a CSV in the app

On the Upload Weekly Data page, choose **Create spreadsheet from my data** below the upload button. Select the Monday that starts the reporting week, add each machine type and its owned count, then enter people and total minutes for each day and time period. Leave both fields blank when an observation was not recorded; enter 0 in both when the observation was recorded and there was no use. Download the CSV, then upload it on the same page.

The builder creates the required columns and assumes all owned machines are available and open. After uploading, broken machines can be marked in Results and Recommendations; this reduces available units in current scores. Availability recorded in the weekly spreadsheet is still used when it is lower. Past-month history continues to use the availability saved with each weekly upload.

## Required columns

Use these column names (capitalization is flexible, but spelling/wording must match):

| Column | Requirement | Example |
|---|---|---|
| `week start date` | ISO date (`YYYY-MM-DD`), Monday; same date on every row; not in the future | `2026-11-16` |
| `equipment name` | Non-empty equipment label | `Treadmill` |
| `number owned` | Whole number, 1 or greater; consistent for that equipment within a week | `10` |
| `time of day` | One of the five allowed labels | `Early morning` |
| `day type` | Day name, Monday through Sunday | `Monday` |
| `total people` | Whole number, 0 or greater | `90` |
| `total minutes` | Whole number, 0 or greater; aggregate person-minutes for the recorded group | `1800` |

## Optional columns

| Column | Requirement | Example |
|---|---|---|
| `number available` | Whole number from 0 through `number owned`; units usable during that observation. Blank defaults to `number owned`. It may vary within the week. | `8` |
| `closed` | Boolean: `true`/`false`, `yes`/`no`, or `1`/`0`. Blank defaults to `false`. A closed observation must have 0 people, 0 minutes, and 0 units available. | `false` |

Use `number available` to record temporary breakdowns. For example, if a gym owns two cable machines but one is working on Tuesday, record `number owned=2`, `number available=1` for that observation. The app uses the latest observed available count when scoring and displays owned and available separately. If zero units are available, the result is marked **Unavailable** and is not scored or recommended for purchase.

Use `closed=true` for a closure/holiday observation. Closed periods are excluded from utilization averages; they are not treated as zero-demand open periods.

## Allowed time bands

- Early morning — 3 hours
- Morning — 3 hours
- Mid-day — 4 hours
- Evening — 3 hours
- Late-night — 3 hours

## Day grouping used by the app

- Weekday: Monday through Friday (5 days)
- Weekend: Saturday and Sunday (2 days)

The separate view shows weekday and weekend results independently. The combined view weights the daily weekday average by 5 and the daily weekend average by 2. If a category is missing, available observations are used and incompleteness is warned about.

## Meaning of `total minutes`

`total minutes` is the combined usage time of all people for that equipment/time/day group (person-minutes), not machine clock-occupancy minutes. For example, 100 people averaging 6 minutes each produces 600 person-minutes. That is not inherently impossible for a single machine in a three-hour band. The app cannot infer queue length or concurrent occupancy from these totals.

## Row and data-quality rules

- Use one row per equipment + time band + day.
- Provide observations for all 7 days and all 5 time bands (35 combinations per equipment) where available. Missing combinations are reported as warnings and excluded from calculations; a missing row is not interpreted as zero usage.
- Use a consistent `number owned` count within the same reporting week. `number available` may vary to record outages.
- Equipment labels are trimmed, repeated whitespace is collapsed, and common plural forms (Treadmills, Bikes, Benches, Squat Racks, Cable Machines, Rowing Machines, Leg Presses) are mapped to their singular display name. Other spelling/synonym differences are not automatically merged; use consistent names.
- Use whole numbers. Negative values, decimals, blanks in required numeric fields, formulas, or zero owned machines are rejected.
- Zero people with positive minutes is rejected. Positive people with zero minutes is rejected unless the row is explicitly marked closed (closed rows must contain zeros).
- An unusually high average minutes/person for a time band is flagged for review, not automatically rejected. Confirm the measurement units before changing data.
- Only the required columns and the two optional columns above are accepted. Extra columns—including member names, IDs, contact details, and check-in information—are rejected.
- Every row in an upload must have the same week-start date.
- Uploads must be for a Monday and may not be future-dated.
- CSV and XLSX are accepted; maximum file size is 5 MB and maximum rows is 5,000.

## Example header

```csv
week start date,equipment name,number owned,time of day,day type,total people,total minutes,number available,closed
```

Use `test-upload-week.csv` or `test-data-google-sheets.xlsx` as a sample. These include all optional columns with units fully available and observations open.
