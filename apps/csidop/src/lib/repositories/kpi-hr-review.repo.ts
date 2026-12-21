import pool, { query } from "@/lib/db/pool";
import { insertAuditEntry } from "@/lib/db/audit";
import type { AuthSession } from "@/lib/types/api";
import { ratingAt } from "@/lib/kpi/workflow";
import { componentPoints, DEFAULT_COMPONENT_MAX, type ComponentMax } from "@/lib/kpi/scoring";
import { getAppraisalForReport, recomputeResultWithHr, type Fail, type Result } from "@/lib/repositories/kpi-appraisal.repo";
import { appraisalFileName, buildAppraisalPdf } from "@/lib/kpi/hr-files";

// HR fills in its own column of the KPI appraisal (the 17 items) inside CSIDOP.
// HR sees the appraisals the HOD has sent to HR, rates every item, and presses
// Complete. HR's ratings are kept apart from the superior's and the HOD's while
// HR works. When HR completes the review, HR's marks REPLACE the HOD's marks for
// the 17 items in the final result (the total and outcome are recalculated); the
// HOD's own marks are kept and still shown. The HOD or the SVP can reopen a
// completed review (with a reason), which puts the HOD's marks back until HR
// completes it again.

const fail = (status: Fail["status"], message: string, problems?: string[]): Fail => ({ ok: false, status, message, problems });
const done = <T>(value: T) => ({ ok: true as const, value });

const isHr = (s: AuthSession) => s.role === "HR";

export interface HrRatingInput { itemId: string; rating: number | null; comment?: string | null }

interface ItemRef { id: string; itemNo: number; section: "Value" | "Bonus"; name: string; weight: number; scaleMax: number }

async function loadItems(cycleId: string): Promise<ItemRef[]> {
  const res = await query<ItemRef>(
    `SELECT id, itemno AS "itemNo", section, name, weight::float AS weight, scalemax AS "scaleMax"
     FROM kpi_item WHERE cycleid = $1 ORDER BY itemno`, [cycleId]);
  return res.rows;
}

async function componentMaxOf(cycleId: string): Promise<ComponentMax> {
  const res = await query<{ config: { componentMax?: ComponentMax } }>(`SELECT config FROM kpi_cycle WHERE id = $1`, [cycleId]);
  return res.rows[0]?.config?.componentMax ?? DEFAULT_COMPONENT_MAX;
}

/** HR's points per component (value /40, bonus /20 by default), from HR's own ratings. Same formula as the HOD column. */
export function hrPoints(items: ItemRef[], ratings: Map<string, number>, max: ComponentMax): { value: number; bonus: number } {
  const entries = (section: ItemRef["section"]) =>
    items.filter((i) => i.section === section).map((i) => ({ weight: i.weight, scaleMax: i.scaleMax, score: ratings.get(i.id) ?? null }));
  return { value: componentPoints(entries("Value"), max.value), bonus: componentPoints(entries("Bonus"), max.bonus) };
}

/** HR progress and points for a set of appraisals of one cycle; used by the HOD's HR report. */
export async function loadHrProgress(cycleId: string, appraisalIds: string[]) {
  const out = new Map<string, { rated: number; value: number | null; bonus: number | null }>();
  if (appraisalIds.length === 0) return { out, itemCount: 0 };
  const [items, max, rows] = await Promise.all([
    loadItems(cycleId),
    componentMaxOf(cycleId),
    query<{ appraisalId: string; itemId: string; rating: number }>(
      `SELECT appraisalid AS "appraisalId", itemid AS "itemId", rating FROM kpi_hr_rating WHERE appraisalid = ANY($1::uuid[])`, [appraisalIds]),
  ]);
  const byAppraisal = new Map<string, Map<string, number>>();
  for (const r of rows.rows) {
    if (!byAppraisal.has(r.appraisalId)) byAppraisal.set(r.appraisalId, new Map());
    byAppraisal.get(r.appraisalId)!.set(r.itemId, r.rating);
  }
  for (const id of appraisalIds) {
    const m = byAppraisal.get(id);
    const pts = m ? hrPoints(items, m, max) : null;
    out.set(id, { rated: m?.size ?? 0, value: pts?.value ?? null, bonus: pts?.bonus ?? null });
  }
  return { out, itemCount: items.length };
}

// ── The list HR works from ──────────────────────────────────────────────────

export async function listHrReview(session: AuthSession, cycleId?: string): Promise<Result<unknown>> {
  if (!isHr(session)) return fail(403, "Only HR can open the HR review");
  const cycles = (await query<{ id: string; name: string }>(
    `SELECT c.id, c.name FROM kpi_cycle c
     WHERE EXISTS (SELECT 1 FROM kpi_appraisal a WHERE a.cycleid = c.id AND a.senttohrat IS NOT NULL)
     ORDER BY c.periodstart DESC`)).rows;
  const cycle = cycles.find((c) => c.id === cycleId) ?? cycles[0] ?? null;
  if (!cycle) return done({ cycles, cycle: null, rows: [], counts: { total: 0, open: 0, completed: 0 }, itemCount: 0 });

  const res = await query<{
    id: string; name: string; roleName: string; deptName: string; sentToHrAt: string; hrCompletedAt: string | null;
  }>(
    `SELECT a.id, s.name, t.displayname AS "roleName", d.deptname AS "deptName", a.senttohrat AS "sentToHrAt", a.hrcompletedat AS "hrCompletedAt"
     FROM kpi_appraisal a
     JOIN staff s ON s.id = a.staffid JOIN department d ON d.id = s.deptid JOIN kpi_template t ON t.id = a.templateid
     WHERE a.cycleid = $1 AND a.senttohrat IS NOT NULL
     ORDER BY (a.hrcompletedat IS NOT NULL), s.name`, [cycle.id]);
  const { out, itemCount } = await loadHrProgress(cycle.id, res.rows.map((r) => r.id));
  const rows = res.rows.map((r) => {
    const p = out.get(r.id);
    const rated = p?.rated ?? 0;
    return { ...r, rated, hrStatus: r.hrCompletedAt ? "Completed" : rated > 0 ? "In progress" : "Not started" };
  });
  const completed = rows.filter((r) => r.hrCompletedAt).length;
  return done({ cycles, cycle, rows, itemCount, counts: { total: rows.length, open: rows.length - completed, completed } });
}

// ── One appraisal, as HR sees it ────────────────────────────────────────────

export async function getHrReview(id: string, session: AuthSession): Promise<Result<unknown>> {
  if (!isHr(session)) return fail(403, "Only HR can open the HR review");
  const d = await getAppraisalForReport(id);
  // Only appraisals the HOD has sent to HR are open to HR.
  if (!d || !d.submittedAt.sentToHr) return fail(404, "Appraisal not found");

  const [hr, max] = await Promise.all([
    query<{ itemId: string; rating: number; comment: string | null }>(
      `SELECT itemid AS "itemId", rating, comment FROM kpi_hr_rating WHERE appraisalid = $1`, [id]),
    componentMaxOf(d.cycleId),
  ]);
  const completed = await query<{ at: string | null; by: string | null }>(
    `SELECT a.hrcompletedat AS at, s.name AS by FROM kpi_appraisal a LEFT JOIN staff s ON s.id = a.hrcompletedby WHERE a.id = $1`, [id]);
  const hrOf = new Map(hr.rows.map((r) => [r.itemId, r]));
  const scoreOf = new Map(d.scores.filter((s) => s.itemId).map((s) => [s.itemId as string, s]));

  const items = d.items.map((i) => {
    const s = scoreOf.get(i.id);
    return {
      id: i.id, itemNo: i.itemNo, section: i.section, name: i.name, description: i.description, weight: i.weight, scaleMax: i.scaleMax,
      inputMode: i.inputMode, bands: i.bands,
      hodScore: i.inputMode === "Certificates" ? d.certResult.score : s ? ratingAt(s, "final") : null,
      hrRating: hrOf.get(i.id)?.rating ?? null,
      hrComment: hrOf.get(i.id)?.comment ?? null,
    };
  });
  const hrNow = hrPoints(d.items as unknown as ItemRef[], new Map(hr.rows.map((r) => [r.itemId, r.rating])), max);
  // The HOD's own column, from the HOD's marks (d.totals already uses HR's marks once HR has completed).
  const hodNow = hrPoints(d.items as unknown as ItemRef[], new Map(items.filter((i) => i.hodScore !== null).map((i) => [i.id, i.hodScore as number])), max);
  return done({
    id: d.id,
    staff: d.staff, deptName: d.deptName, cycle: d.cycle,
    sentToHrAt: d.submittedAt.sentToHr,
    completedAt: completed.rows[0]?.at ?? null, completedBy: completed.rows[0]?.by ?? null,
    locked: !!completed.rows[0]?.at,
    items, certs: d.certs,
    componentMax: max,
    totals: { hod: hodNow, hr: hrNow, kra: d.totals.kra, current: d.totals.total, currentOutcome: d.snapshot?.outcome ?? null },
    outcomeBands: d.outcomeBands,
  });
}

// ── Saving HR's ratings ─────────────────────────────────────────────────────

async function loadForUpdate(client: { query: typeof query }, id: string) {
  const res = await client.query<{ cycleId: string; sentToHrAt: string | null; hrCompletedAt: string | null }>(
    `SELECT cycleid AS "cycleId", senttohrat AS "sentToHrAt", hrcompletedat AS "hrCompletedAt" FROM kpi_appraisal WHERE id = $1 FOR UPDATE`, [id]);
  return res.rows[0] ?? null;
}

export async function saveHrRatings(id: string, session: AuthSession, inputs: HrRatingInput[]): Promise<Result<{ saved: number }>> {
  if (!isHr(session)) return fail(403, "Only HR can fill in the HR column");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const a = await loadForUpdate(client as never, id);
    if (!a || !a.sentToHrAt) { await client.query("ROLLBACK"); return fail(404, "Appraisal not found"); }
    if (a.hrCompletedAt) { await client.query("ROLLBACK"); return fail(409, "The HR review is already completed. Ask the HOD to reopen it if something must change."); }

    const items = new Map((await loadItems(a.cycleId)).map((i) => [i.id, i]));
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const input of inputs) {
      const item = items.get(input.itemId);
      if (!item) { problems.push("An item does not belong to this appraisal"); continue; }
      if (seen.has(input.itemId)) { problems.push(`Item ${item.itemNo} appears twice`); continue; }
      seen.add(input.itemId);
      if (input.rating !== null && (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > item.scaleMax)) {
        problems.push(`Item ${item.itemNo} (${item.name}): the rating must be a whole number from 1 to ${item.scaleMax}`);
      }
    }
    if (problems.length > 0) { await client.query("ROLLBACK"); return fail(400, "Some ratings are not valid", problems); }

    for (const input of inputs) {
      if (input.rating === null) {
        await client.query(`DELETE FROM kpi_hr_rating WHERE appraisalid = $1 AND itemid = $2`, [id, input.itemId]);
        continue;
      }
      const comment = input.comment?.trim() ? input.comment.trim().slice(0, 1000) : null;
      await client.query(
        `INSERT INTO kpi_hr_rating (appraisalid, itemid, rating, comment, ratedby)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (appraisalid, itemid) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, ratedby = EXCLUDED.ratedby, updatedat = now()`,
        [id, input.itemId, input.rating, comment, session.staffId]);
    }
    await insertAuditEntry(
      { entityName: "KPI_APPRAISAL", entityId: id, action: "Update", fieldName: "HR ratings", newValue: `${inputs.length} item(s) saved by HR`, performedBy: session.staffId },
      client as never);
    await client.query("COMMIT");
    return done({ saved: inputs.length });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function completeHrReview(id: string, session: AuthSession): Promise<Result<{ completedAt: string }>> {
  if (!isHr(session)) return fail(403, "Only HR can complete the HR review");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const a = await loadForUpdate(client as never, id);
    if (!a || !a.sentToHrAt) { await client.query("ROLLBACK"); return fail(404, "Appraisal not found"); }
    if (a.hrCompletedAt) { await client.query("ROLLBACK"); return fail(409, "The HR review is already completed"); }

    const items = await loadItems(a.cycleId);
    const rated = new Set((await client.query<{ itemId: string }>(`SELECT itemid AS "itemId" FROM kpi_hr_rating WHERE appraisalid = $1`, [id])).rows.map((r) => r.itemId));
    const missing = items.filter((i) => !rated.has(i.id)).map((i) => `Item ${i.itemNo}: ${i.name}`);
    if (missing.length > 0) { await client.query("ROLLBACK"); return fail(409, `Rate every item before completing (${missing.length} missing)`, missing); }

    const upd = await client.query<{ at: string }>(
      `UPDATE kpi_appraisal SET hrcompletedat = now(), hrcompletedby = $2, updatedat = now() WHERE id = $1 RETURNING hrcompletedat AS at`, [id, session.staffId]);
    // HR's marks now replace the HOD's marks in the result.
    const result = await recomputeResultWithHr(client as never, id);
    await insertAuditEntry(
      { entityName: "KPI_APPRAISAL", entityId: id, action: "StatusChange", fieldName: "HR review", oldValue: "Open", newValue: "Completed", performedBy: session.staffId },
      client as never);
    await insertAuditEntry(
      { entityName: "KPI_APPRAISAL", entityId: id, action: "Update", fieldName: "Total points", oldValue: result.oldTotal === null ? null : String(result.oldTotal), newValue: String(result.newTotal),
        reason: `HR's marks replaced the HOD's marks for the 17 items.${result.oldOutcome !== result.newOutcome ? ` Outcome: ${result.oldOutcome ?? "-"} -> ${result.newOutcome ?? "-"}.` : ""}`.slice(0, 500), performedBy: session.staffId },
      client as never);
    await client.query("COMMIT");
    return done({ completedAt: upd.rows[0].at });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** The HOD (own department) or the SVP reopens a completed HR review so HR can correct it. A reason is required. */
export async function reopenHrReview(id: string, session: AuthSession, reason: string): Promise<Result<{ reopened: true }>> {
  if (session.role !== "HOD" && session.role !== "SVP") return fail(403, "Only the HOD or the SVP can reopen an HR review");
  if (reason.trim().length < 5) return fail(400, "Please give a reason (at least 5 characters)");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const owner = await client.query<{ deptId: string }>(
      `SELECT s.deptid AS "deptId" FROM kpi_appraisal a JOIN staff s ON s.id = a.staffid WHERE a.id = $1`, [id]);
    if (!owner.rows[0] || (session.role === "HOD" && owner.rows[0].deptId !== session.departmentId)) { await client.query("ROLLBACK"); return fail(404, "Appraisal not found"); }
    const a = await loadForUpdate(client as never, id);
    if (!a || !a.sentToHrAt) { await client.query("ROLLBACK"); return fail(404, "Appraisal not found"); }
    if (!a.hrCompletedAt) { await client.query("ROLLBACK"); return fail(409, "The HR review is not completed, so there is nothing to reopen"); }
    await client.query(`UPDATE kpi_appraisal SET hrcompletedat = NULL, hrcompletedby = NULL, updatedat = now() WHERE id = $1`, [id]);
    // The HOD's marks count again until HR completes the review once more.
    const result = await recomputeResultWithHr(client as never, id);
    await insertAuditEntry(
      { entityName: "KPI_APPRAISAL", entityId: id, action: "StatusChange", fieldName: "HR review", oldValue: "Completed", newValue: "Open", reason: reason.trim().slice(0, 500), performedBy: session.staffId },
      client as never);
    await insertAuditEntry(
      { entityName: "KPI_APPRAISAL", entityId: id, action: "Update", fieldName: "Total points", oldValue: result.oldTotal === null ? null : String(result.oldTotal), newValue: String(result.newTotal),
        reason: "HR review reopened: the HOD's marks count again until HR completes it", performedBy: session.staffId },
      client as never);
    await client.query("COMMIT");
    return done({ reopened: true as const });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** The printable form for HR. Same file as the one emailed to HR; available once HR has completed its review. */
export async function getHrReviewPdf(id: string, session: AuthSession): Promise<Result<{ pdf: Buffer; filename: string }>> {
  if (!isHr(session)) return fail(403, "Only HR can download this form");
  const d = await getAppraisalForReport(id);
  if (!d || !d.submittedAt.sentToHr) return fail(404, "Appraisal not found");
  if (!d.hr.completedAt) return fail(409, "Complete the HR review first. The printable form is available once HR's marks are final.");
  return done({ pdf: await buildAppraisalPdf(d), filename: appraisalFileName(d) });
}
