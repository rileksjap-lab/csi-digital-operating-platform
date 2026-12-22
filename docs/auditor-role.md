# Auditor role (read-only)

An **Auditor** can open every module of CSIDOP and download files, but cannot change anything.

## What the Auditor can see

What the HOD sees for the CSI department: dashboard, calendar, work orders, workloads, capacity, Work Performance, skills, tenders, Transformation Plan, leave, recognition, reports, and in Admin the **audit log, staff, roles, departments and role permissions**. Downloads those screens offer (PDF, CSV, evidence files, generated reports) work.

## What is closed

- **KPI appraisal**, the whole module: forms, ratings, comments, HR report, HR review, calibration, setup. Appraisal entries are also left out of the audit log. (Work Performance, which is calculated from work orders, stays open.)
- **Other Admin settings**: pending approvals, request types and SLA, task templates, IT knowledge questions, tiers, factors, role split, system settings.
- **Any change.** Every request that writes is refused ("Auditor accounts are read-only"). The one POST allowed is building a report on the Reports screen, which writes nothing.

All of this is enforced on the server, at the one place every API route starts (`requireAuth` with `lib/auth/auditor.ts`), so routes added later are read-only for the Auditor too. New KPI or Admin routes are closed to the Auditor unless added to the list there.

## Buttons

A banner says the account is read-only, and buttons that change things are hidden (`components/layout/read-only-buttons.tsx`, recognised by their label). This is tidying only; a control it misses is still refused by the server.

## Creating the account (HOD)

**Admin > Staff > Add Staff**: name, the email they sign in with (SSO, no password), role **Auditor**, and a department **other than CSI** (the system refuses CSI, so the Auditor does not appear in CSI's staff, capacity or leave lists). The Auditor reads CSI data whatever department is chosen.

When the audit ends, set the account to **Inactive** (Admin > Staff). A session already open ends at the latest 8 hours after sign-in.

## Things to know

- Downloads leave the system with the Auditor.
- The audit log records changes, not who looked at what.
