# Recognition (points, badges, leaderboard)

Menu: **Recognition**. Recognition only: it never changes KPI appraisal marks.

## How it works

- **Points are not stored.** They are worked out each time from the real records, so nobody can edit them, nothing needs a nightly job, and a change of rules applies straight away.
- **Monthly leaderboard plus a running total for the year.** The year is the sum of the capped months.
- **Everyone in CSI sees the same board:** the top N (default 5, people with equal points share a rank) and their own breakdown. Only people with points are listed.
- **The HOD and SVP are not ranked.** They set the rules and can see the full ranking and anyone's breakdown.
- **Switched OFF until the HOD turns it on** (Recognition > Setup > "Recognition is on").
- Dates are Malaysia time (`Asia/Kuala_Lumpur`). Work orders that closed at 00:30 on the 1st count in the new month.

## What earns points (starting values, all editable in Setup)

| Event | Points | Monthly max | Where it comes from |
|---|---|---|---|
| Work order closed | 10 | none | Assigned person; closing date = latest "Approved" decision (same as the KPI dashboard) |
| Closed on or before the due date | 5 | none | Bonus on top; needs a due date |
| Task completed | 2 | 20 | Active tasks with a completed date, on work orders that are not cancelled |
| Effort logged | 1 per day | 22 | A day with hours logged. Days before Recognition went live count however late they were entered; from the live date the effort must be logged within 3 days (habit, not hours) |
| Evidence uploaded | 2 | 20 | Not removed |
| Discussion reply | 1 | 10 | Work order discussion |
| Certification earned | 20 | none | Status Verified, issue date in the month |
| Training completed | 10 | none | Training plan item marked Completed |
| Skill self-assessment confirmed | 5 | none | Reviewed and confirmed |
| IT knowledge quiz taken | 5 | none | Quarterly quiz attempt |
| Tender bid taken part in | 5 | none | Owner of a closed "Tender / RFP" work order (same as the Tender OO leaderboard), counted in the month it closed, won or not. On top of "work order closed" |
| Tender won | 15 | none | Tender work order recorded as Won |

The monthly maximum stops points being farmed (for example splitting one task into ten).

## "How points are counted" button

Every staff member sees a button **How points are counted** at the top of the Recognition page. It opens a plain-language explanation: what earns points, the monthly limits, how month and year scores are worked out, the leaderboard rules, the badges and what does not count. The numbers are read from the live Setup (never typed text), so if the HOD changes a rule the explanation changes with it. It is shown whenever Recognition is switched on, so staff can check any number (together with the "How the points were earned" table) for due diligence.

## Start date and live date

- **Count events from** (Setup): events before this date earn nothing. The HOD can pick any date, for example 1 Jul 2026 to include the whole KPI H2 season. Empty = from 1 January of each year. Because points are derived, changing it recalculates everything at once, so try a few dates in the HOD preview before switching on.
- **Live date** is set automatically the first time the HOD switches Recognition on and never moves afterwards. It only affects the effort rule (above). Before it is set (preview), today counts as the live date.

## Badges

Earned from the **real count** of events (not the capped points), within one month or the year. Starting set: Closer, Always on time, Steady logger, Evidence champion, Team player, Certified, Lifelong learner, Deal maker. The HOD can switch each off and change the number needed.

## Before switching on

1. Open Recognition > Setup and read the rules.
2. Decide "Count events from". Leave empty to count from 1 January, or use **1 Jan 2027** for a fresh start.
3. Check the numbers on the Results tab with a person picked, then tick **Recognition is on** and Save.

Every change to a rule, badge or setting is written to the audit log.

## Staff message (copy and send)

> Recognition is now in CSIDOP (menu: Recognition). You earn points automatically from your normal work: closing work orders (extra for on time), logging effort daily, uploading evidence, certifications, training and more. There is a monthly top 5 and a yearly total, plus badges. Nothing to submit and nothing to claim. It does not affect your KPI appraisal marks.

## Not in phase 1

Manual kudos from the HOD, team challenges, badge notifications, rewards.

## Checks

- `node scripts/recognition/scoring.acceptance.ts` (caps, badges, ties, switched-off rules).
- Migration: `059_recognition.sql` (3 tables: setting, rule, badge; no per-person data).
