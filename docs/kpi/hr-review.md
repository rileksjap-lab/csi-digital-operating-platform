# KPI appraisal: HR fills in its own column in CSIDOP

The paper form has an **HOD** column and an **HR** column for the 17 items (13 value items and 4 bonus items). HR used to receive the finalised form by email and type its column in by hand. HR now rates the 17 items inside CSIDOP, so nothing is typed twice.

## How it works

1. The HOD finalises the appraisals and presses **Send to HR** (unchanged). The email with the PDFs still goes out as a copy.
2. HR logs in (Microsoft sign-in, like everyone) and sees only **KPI HR Review**: the appraisals that were sent to HR, with *Waiting for HR / In progress / Completed*.
3. HR opens one appraisal and rates **all 17 items** with the same scale as the form (1 to 10 for items 1-9, 1 to 5 for the rest). The HOD's mark is shown for reference. An optional comment per item. **Save** keeps a draft; HR can come back.
4. **Complete review** needs all 17 items rated and then locks HR's column.
5. If HR must correct something, the **HOD or SVP reopens** it from the HR report (a reason is required and goes to the audit log).

HR's marks are **separate marks**. They are shown beside the HOD's on the PDF form and in the HR report, and they **never change the finalised total or outcome**.

## Where each person sees it

| Who | What they see |
|---|---|
| HR | KPI HR Review (list and form) and Recognition (read only). Everything else is refused by the server, not just hidden. |
| HOD / SVP | In **HR report**: a new "HR review" column (Waiting / In progress / Completed with HR's points) and **Reopen for HR**. The PDF form (download or resend) has the HR column filled in. |
| The staff member | Nothing of HR's marks. |

## Recognition for HR

HR also has **Recognition** in its menu, **read only**: the top of the monthly and yearly leaderboard of the department that has Recognition switched on (the same view a staff member gets), the "How points are counted" panel and the badges. HR is not ranked, cannot open anyone's breakdown or the full list, and cannot open Recognition setup. If nobody has switched Recognition on yet, HR sees "not switched on yet".

## Setting up the HR accounts (no username or password)

CSIDOP has no local passwords. HR signs in with their company Microsoft account, like everyone else.

1. The HR person opens the CSIDOP login page and uses **Register**: name, company email, department (the department HR belongs to), and the one-time code sent to that email.
2. The HOD opens **Admin > Pending staff**, picks the role **HR Officer** and approves.
3. The HR person signs in. The email they register with must be exactly the one they use for Microsoft sign-in.

Do the same for each HR person (two people for now). Nobody else needs the HR Officer role.

## Rules worth knowing

- Only appraisals that have been **sent to HR** appear. HR cannot see drafts or appraisals still in review.
- The HR role can reach nothing outside the HR review (work orders, tenders, capacity, recognition and so on all return "forbidden"). The check is in one place that every API route passes through.
- Every save, completion and reopening is in the audit log (entity `KPI_APPRAISAL`, field "HR ratings" or "HR review").
- Item 8 (Employee Certifications): the HOD column shows the calculated score from the certificate table; HR still rates it on its own.
- Migration `062_kpi_hr_review.sql` adds the role, the table `KPI_HR_RATING` and two columns on `KPI_APPRAISAL`.

## Deploy

```bash
cd ~/csidop && git pull
sudo -u postgres psql -d csidop -v ON_ERROR_STOP=1 -1 -f - < apps/csidop/migrations/062_kpi_hr_review.sql
cd apps/csidop && npm run build && pm2 restart csidop
```
