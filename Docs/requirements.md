# Gym Equipment Congestion Grader: Requirements

No code is included in this document. It describes what the system must do.

> **Implementation amendment:** The security and account model below includes
> original prototype assumptions. The shared-Supabase implementation amendment
> at the end records the current individual-account and gym-membership model,
> and explicitly lists requirements that remain outstanding. Historical
> assumptions and REQ-31–33 are retained rather than silently removed.

## 1. Who uses it

| Person | What they do |
|---|---|
| **Gym manager** (also covers gym owner) | Signs in to the front end for **their own gym only**. Uploads the weekly spreadsheet and the floor plan, sets per-machine limits, and reads grades, the map, and recommendations. |
| **Backend operator** | Anyone who holds the backend password. Sets up gyms and resets gym passwords. Never sees data from outside a task they are doing. |

## 2. How the numbers work (plain English)

For one machine type, in one time of day:

1. **People per hour** = total people ÷ hours in that time of day.
2. **Minutes per person** = total minutes ÷ total people.
3. **Points** = (minutes per person ÷ 5) × people per hour ÷ number of machines owned of that type.
4. A machine type is **backed up** when its points are **more than** its limit. The starting limit is **12**. A manager can change the limit for each machine type. Exactly 12 is *not* backed up.

Hours in each time of day: early morning 6am–9am = **3**, morning 9:01am–12pm = **3**, mid-day 12:01pm–4pm = **4**, evening 4:01pm–7pm = **3**, late-night 7:01pm–10pm = **3**.

## 3. Assumptions (every one I had to make)

| # | Assumption | Why it matters |
|---|---|---|
| A1 | The front end should require manager sign-in, with a gym-specific session. | Important security requirement; **not implemented in this prototype**. |
| A2 | There is **one shared backend password** (as you described), stored only in protected settings, never in the program itself. | Shared passwords cannot show who did what. Individual operator accounts would be safer. |
| A3 | **More than one gym exists** in the system. | Needed for the "no leaking between gyms" worry. |
| A4 | `total minutes` is aggregate person-minutes; the score uses minutes/person and people/hour, divided by operationally available units. | Prevents interpreting aggregated person-minutes as clock occupancy. |
| A5 | One row per machine type, time band, and day: week start date, equipment name, number owned, time of day, day type, total people, total minutes. Optional columns: number available and closed. | Defines a valid file and allows outage/closure context. |
| A6 | Weekday is Monday–Friday (5 days); weekend is Saturday–Sunday (2 days). Combined results weight the weekday daily average 5 and weekend daily average 2. | Resolves the previous Friday classification conflict. |
| A7 | The five time bands touch each other with no gaps (9:00 to 9:01 is not a real gap). | Hours per band are 3, 3, 4, 3, 3. |
| A8 | "Live" map means it **updates whenever the data, limits, toggle, or time of day change**. It is not real-time sensor data, because data arrives weekly. | Sets expectations. |
| A9 | Results and Recommendations use the **most recent uploaded week**. Past Month Report charts the four calendar weeks ending with the latest upload. Missing weeks are shown as gaps and are not treated as zero; available weekly values are averaged. | Separates current results from the monthly trend. |
| A10 | Letter grades use points as a percentage of the machine's configured limit: E (Empty) at 15% or less, C above 15% and below 50%, B from 50% to below 75%, A from 75% through 100%, and F above 100%. Unavailable results are ungraded. | E identifies very low utilization; F preserves the existing strictly-over-limit backed-up rule. |
| A11 | The estimated additional capacity is calculated from the score demand numerator divided by the limit, rounded up, minus the latest available units. | Estimate only; unavailable owned units may be repair candidates rather than purchases. |
| A12 | Floor plan is a **PNG or JPG up to 10 MB**. The manager places each machine on it by hand. | The system cannot guess machine positions. |
| A13 | Spreadsheet is **.xlsx or .csv, up to 5 MB and 5,000 rows**. | Limits abuse and mistakes. |
| A14 | The recommendation wording is produced by **fixed rules, not AI judgment**. If an AI writes the sentences, it may only reword numbers the rules already computed. | Prevents a "bad recommendation" from invented facts. |
| A15 | Data older than **2 weeks** triggers a warning on every screen. | A stale week can mislead. |
| A16 | The backend operator can create a gym, reset a gym's password, and delete a gym's data. That is all. | You did not list operator tasks. |

## 4. User stories and EARS criteria

EARS patterns used: *ubiquitous* ("The system shall"), *event* ("When"), *state* ("While"), *unwanted* ("If… then"), *optional* ("Where").

### Story 1: Upload weekly data
*As a gym manager, I want to upload this week's spreadsheet so my gym's picture stays current.*

- **REQ-01** (event) When a signed-in manager uploads a valid .xlsx or .csv file, the system shall save the data for that manager's gym and confirm in plain English how many rows were saved.
- **REQ-02** (ubiquitous) The system shall require these columns: week start date, equipment name, number owned, time of day, day type, total people, total minutes. It may accept optional columns `number available` and `closed`.
- **REQ-03** (unwanted) If a file has a problem, then the system shall save **nothing** and shall name the row and column and say how to fix it in plain English.
- **REQ-04** (unwanted) If a time of day is not one of the five fixed names, then the system shall reject the file and list the five allowed names.
- **REQ-05** (unwanted) If a required number is negative, blank, or not a whole number, or if number owned is less than 1, or if minutes are above zero while people are zero, or if people are above zero while minutes are zero, then the system shall reject the file and explain which value is wrong. An explicitly closed observation must have zero people, zero minutes, and zero available units.
- **REQ-06** (event) When the uploaded week already exists for that gym, the system shall ask in plain English whether to replace it or cancel, and shall change nothing until the manager answers.
- **REQ-07** (state) While data is less than 5 years old, the system shall keep it; when data becomes older than 5 years, the system shall delete it.

### Story 2: Understand what is busy
*As a gym manager, I want each machine scored by time of day so I can see what gets backed up.*

- **REQ-08** (ubiquitous) The system shall use these fixed hours per time of day: early morning 3, morning 3, mid-day 4, evening 3, late-night 3.
- **REQ-09** (ubiquitous) The system shall calculate people per hour as total people divided by the hours in that time of day.
- **REQ-10** (ubiquitous) The system shall calculate minutes per person as total minutes divided by total people, and shall treat it as 0 when total people is 0.
- **REQ-11** (ubiquitous) The system shall calculate points as (minutes per person ÷ 5) × people per hour ÷ number of machines available. If no units are available, the system shall mark the result unavailable and shall not score or recommend additional purchases.
- **REQ-12** (event) When points are **more than** a machine's limit, the system shall label that machine type "Backed up" for that time of day; at or below the limit it shall label it "Not backed up".
- **REQ-13** (ubiquitous) The system shall start every machine type with a limit of 12.
- **REQ-14** (event) When a manager sets a new limit for a machine type, the system shall accept a number above 0, apply it to that gym's results straight away, and reject any other value with a plain-English message.
- **REQ-15** (ubiquitous) The system shall rank all machine types by points, highest first, within each time of day.
- **REQ-16** (event) When the manager turns the weekend toggle to "separate", the system shall show weekday and weekend results separately; when set to "same", it shall combine them using a 5:2 weighting (Monday–Friday versus Saturday–Sunday).
- **REQ-17** (event) When the manager chooses 1, 4, or 12 weeks, the system shall use a calendar window ending at the latest uploaded week, flag missing weeks, and average available weekly observations before scoring.

### Story 3: Get a recommendation
*As a gym manager, I want a plain recommendation so I know when to add capacity.*

- **REQ-18** (event) When a machine type is above its utilization limit, the system shall prompt the manager to review capacity/availability for that equipment and time of day; it shall not present the result as a measured queue or an automatic purchase instruction.
- **REQ-19** (event) When a capacity review prompt is shown, the system shall show the estimated additional operational capacity, rounded up, as described in A11.
- **REQ-20** (ubiquitous) The system shall show, with every capacity review prompt, the numbers behind it: people per hour, minutes per person, points, limit, available units, and owned units.
- **REQ-21** (state) While no machine is backed up in the chosen view, the system shall say so plainly instead of showing an empty screen.
- **REQ-22** (state) While any equipment/time result is based on data more than 2 weeks old, the system shall identify that result as stale.
- **REQ-23** (ubiquitous) The system shall produce recommendations from fixed rules applied to validated data only.

### Story 4: See it on the floor plan
*As a gym manager, I want a map of my floor showing backed-up machines.*

- **REQ-24** (event) When a manager uploads a PNG or JPG floor plan up to 10 MB, the system shall store it for that gym and show it.
- **REQ-25** (event) When a manager places a machine on the floor plan, the system shall remember its position.
- **REQ-26** (state) While a time of day is selected, the system shall show each placed machine on the map as backed up or not.
- **REQ-27** (event) When data, a limit, the weekend toggle, the week range, or the time of day changes, the system shall refresh the map without the manager reloading the page.
- **REQ-28** (ubiquitous) The system shall mark backed-up machines with both a color and a text label or icon, so the map does not rely on color alone.
- **REQ-29** (ubiquitous) The system shall show a list of all machine types next to the map with their status.
- **REQ-30** (state) While a gym has no floor plan, the system shall show the list and tell the manager in plain English to upload a floor plan.

### Story 5: Run the system
*As a backend operator, I want to set up gyms safely.*

- **REQ-31** (event) When a signed-in operator creates a gym, the system shall create that gym with its own manager password.
- **REQ-32** (event) When a signed-in operator resets a gym's password, the system shall make the old password stop working immediately.
- **REQ-33** (event) When a signed-in operator deletes a gym's data, the system shall ask for confirmation first and shall remove that gym's data, including its floor plan.

### Story 6: Plain English everywhere
- **REQ-34** (ubiquitous) The system shall write every question, message, and error in common English, with no codes or technical terms, saying what happened and what to do next.

## 5. Current prototype notes (implementation status)

This requirements document describes the intended product. See the shared-Supabase implementation amendment below for the current authentication and authorization implementation and its remaining gaps. This section's original prototype note about gym-name access and service-role storage describes the pre-authentication implementation, not the current intended access model.

Current data conventions: reporting weeks start Monday; weekdays are Monday–Friday and weekends Saturday–Sunday; combined weekday/weekend averages use 5:2 weighting. `total minutes` means aggregate person-minutes. Optional `closed` observations are excluded from scoring; optional `number available` can vary by day and is used in the score. A selected 1-, 4-, or 12-week view is a calendar window relative to the latest uploaded week, and gaps are surfaced rather than treated as zero. The prototype does not collect queue lengths or wait times and is not authenticated; see README limitations.

## 6. Non-goals

The system will **not**:

- Record or store anything about individual members (names, IDs, check-in times, photos).
- Handle payments, billing, or subscriptions.
- Read data live from sensors, door counters, or machine software.
- Place orders for, price, or choose specific equipment brands.
- Predict future busyness or use machine learning to guess; it only applies the fixed rules above.
- Show letter grades or any scoring other than points, rank, and backed-up status.
- Offer mobile apps, email alerts, or text notifications.
- Let managers see or compare other gyms.
- Let a manager change the five time-of-day hours.
- Detect where machines are on a floor plan automatically.
- Provide individual named accounts for the backend (see A2).

## 7. Shared-Supabase implementation amendment

This amendment records the requested multi-user shared-database behavior while
preserving the preceding product requirements and roadmap:

- Each user signs in with an individual Supabase Auth email/password account.
  The deployed application supplies its Supabase project URL and publishable
  key; end users do not provide Supabase project credentials.
- `gym_memberships` maps an Auth user to a specific gym with an `admin` or
  `member` role. Membership assignment is a trusted-operator task. A gym name
  or a caller-supplied gym ID alone grants no access.
- Admins can read and write gym data; members can read only. API routes verify
  the signed-in user and membership, and database RLS/private Storage policies
  independently enforce gym boundaries. Users cannot grant themselves
  memberships.
- No migration auto-assigns users to gyms or removes existing data. Operators
  must map authorized accounts to existing gym UUIDs.
- The original A2 shared backend password is superseded for application
  sign-in; named Auth accounts provide actor identity. The old password-based
  operator requirements are not implemented by replacing this model with a
  shared password.
- The original non-goal of individual named backend accounts is superseded for
  GymOP application users. The deployed application uses individual user
  accounts; this does not add a separate backend-operator role or self-service
  account administration.
- REQ-31–33 (operator gym creation, password reset, and confirmed gym/data
  deletion) remain outstanding. Their administrative equivalents need an
  explicitly designed trusted-operator workflow; no public endpoint or
  self-service membership mutation is introduced.
- Supabase dashboard configuration and local/deployment setup are described
  in `SUPABASE_SETUP.md`. Password policy and Auth-provider rate limits must
  be configured in Supabase; explicit inactivity expiry, account recovery,
  user invitations, and operator lifecycle tooling remain open requirements.
- The five-year upload cleanup remains request-driven: an authorized admin
  read removes expired upload rows, while a member read only filters them from
  results. There is no scheduled purge, so production must add/verify a trusted
  cleanup schedule before claiming REQ-07 is fully met.
