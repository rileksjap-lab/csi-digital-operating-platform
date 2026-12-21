import { query } from "@/lib/db/pool";
import { insertAuditEntry } from "@/lib/db/audit";
import type { AuthSession } from "@/lib/types/api";
import type { Fail, Result } from "@/lib/repositories/leave.repo";
import {
  rankPeople, scorePerson,
  type Badge, type Counts, type PersonScore, type Rule, type RuleCode,
} from "@/lib/recognition/scoring";
import type { RecognitionConfigOp } from "@/lib/validations/recognition.schema";

// Recognition: points, badges and a leaderboard worked out from the real
// records. Nothing is stored per person, so there is nothing to tamper with and
// a change of rules applies straight away (see migration 059).
//
//   * Everyone in the department sees the same leaderboard (top N, ties included)
//     and their own breakdown. Only the HOD and the SVP see the full ranking.
//   * HOD and SVP are not ranked: they set the rules and read the results.
//   * Dates are Malaysia time (Asia/Kuala_Lumpur), so an event just after
//     midnight lands on the right day whatever the server's timezone is.

const done = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (status: Fail["status"], message: string): Fail => ({ ok: false, status, message });

const TZ = "Asia/Kuala_Lumpur";
const isManager = (s: AuthSession) => s.role === "HOD" || s.role === "SVP";

/** Today's date in Malaysia ("YYYY-MM-DD"), whatever the server clock says. */
export function todayKl(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Today's year and month in Malaysia, whatever the server clock says. */
export function currentPeriod(now = new Date()): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).formatToParts(now);
  return { year: Number(parts.find((p) => p.type === "year")!.value), month: Number(parts.find((p) => p.type === "month")!.value) };
}

// ── Rules, badges and settings ─────────────────────────────────────────────

interface RuleRow { id: string; code: RuleCode; label: string; description: string; points: number; monthlycap: number | null; active: boolean }
interface BadgeRow { id: string; code: string; name: string; description: string; emoji: string; rulecode: RuleCode; threshold: number; scope: "month" | "year"; active: boolean }
interface Setting { id: string | null; enabled: boolean; topN: number; startsFrom: string | null; liveSince: string | null }

async function loadRules(): Promise<RuleRow[]> {
  return (await query<RuleRow>(`SELECT id, code, label, description, points, monthlycap, active FROM recognition_rule ORDER BY sortorder, code`)).rows;
}
async function loadBadges(): Promise<BadgeRow[]> {
  return (await query<BadgeRow>(`SELECT id, code, name, description, emoji, rulecode, threshold, scope, active FROM recognition_badge ORDER BY sortorder, code`)).rows;
}
async function loadSetting(deptId: string): Promise<Setting> {
  const res = await query<{ id: string; enabled: boolean; topn: number; startsfrom: string | null; livesince: string | null }>(
    `SELECT id, enabled, topn, to_char(startsfrom, 'YYYY-MM-DD') AS startsfrom, to_char(livesince, 'YYYY-MM-DD') AS livesince
     FROM recognition_setting WHERE deptid = $1`, [deptId]);
  const r = res.rows[0];
  // Not set up yet: switched off until the HOD has reviewed the rules.
  return r ? { id: r.id, enabled: r.enabled, topN: r.topn, startsFrom: r.startsfrom, liveSince: r.livesince } : { id: null, enabled: false, topN: 5, startsFrom: null, liveSince: null };
}

const toRule = (r: RuleRow): Rule => ({ code: r.code, label: r.label, description: r.description, points: r.points, monthlyCap: r.monthlycap, active: r.active });
const toBadge = (b: BadgeRow): Badge => ({ code: b.code, name: b.name, description: b.description.replace("{n}", String(b.threshold)), emoji: b.emoji, ruleCode: b.rulecode, threshold: b.threshold, scope: b.scope, active: b.active });

// ── Counting the real events ───────────────────────────────────────────────
// Every query returns (staffid, m = month 1-12, n) for the people who take part
// (active, in the department, not HOD/SVP) in [$2, $3).

const PEOPLE = (col: string) =>
  `JOIN staff s ON s.id = ${col} AND s.deptid = $1 AND s.status = 'Active'
   JOIN role r ON r.id = s.roleid AND r.rolecode NOT IN ('HOD', 'SVP')`;
const KL = (col: string) => `(${col} AT TIME ZONE '${TZ}')::date`;

// Closing date of a work order (alias w) as c.d: the latest "Approved" decision, the same definition the KPI
// dashboard uses (updatedat is only a fallback: it changes whenever a closed work order is edited).
const CLOSED_ON = `CROSS JOIN LATERAL (
  SELECT ${KL(`COALESCE((SELECT MAX(ar.decisiondate) FROM approval_record ar WHERE ar.csi_wo_id = w.id AND ar.decision = 'Approved'), w.updatedat, w.createdat)`)} AS d
) c`;

type Row = { staffid: string; m: number; n: number; ontime?: number };

function put(counts: Counts, code: RuleCode, rows: { staffid: string; m: number; n: number }[]) {
  const byStaff = new Map<string, number[]>();
  for (const r of rows) {
    const months = byStaff.get(r.staffid) ?? new Array(12).fill(0);
    months[r.m - 1] = r.n;
    byStaff.set(r.staffid, months);
  }
  counts[code] = byStaff;
}

async function loadCounts(deptId: string, from: string, to: string, liveFrom: string, active: Set<RuleCode>): Promise<Counts> {
  const p = [deptId, from, to];
  const q = (sql: string, extra: string[] = []) => query<Row>(sql, [...p, ...extra]).then((r) => r.rows);
  const counts: Counts = {};
  const jobs: Promise<void>[] = [];
  const job = (codes: RuleCode[], run: () => Promise<void>) => { if (codes.some((c) => active.has(c))) jobs.push(run()); };

  job(["wo_closed", "wo_ontime"], async () => {
    const rows = await q(
      `SELECT w.assignedto AS staffid, EXTRACT(MONTH FROM c.d)::int AS m, COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE w.duedate IS NOT NULL AND c.d <= w.duedate)::int AS ontime
       FROM csi_wo w ${PEOPLE("w.assignedto")}
       ${CLOSED_ON}
       WHERE w.status = 'Closed' AND c.d >= $2::date AND c.d < $3::date
       GROUP BY 1, 2`);
    put(counts, "wo_closed", rows);
    put(counts, "wo_ontime", rows.map((r) => ({ staffid: r.staffid, m: r.m, n: r.ontime ?? 0 })));
  });

  job(["task_done"], async () => put(counts, "task_done", await q(
    `SELECT t.assignedto AS staffid, EXTRACT(MONTH FROM t.datecompleted)::int AS m, COUNT(*)::int AS n
     FROM wo_task t JOIN csi_wo w ON w.id = t.csi_wo_id AND w.status <> 'Cancelled' ${PEOPLE("t.assignedto")}
     WHERE t.status = 'Active' AND t.datecompleted >= $2::date AND t.datecompleted < $3::date
     GROUP BY 1, 2`)));

  // One point per day with effort: the habit we want, not the hours. Days before Recognition went live count
  // however late they were entered (otherwise the history would look empty); from the live date on, the effort
  // must be logged within 3 days of the work.
  job(["effort_day"], async () => put(counts, "effort_day", await q(
    `SELECT e.staffid, EXTRACT(MONTH FROM e.logdate)::int AS m, COUNT(DISTINCT e.logdate)::int AS n
     FROM effort_log e ${PEOPLE("e.staffid")}
     WHERE e.logdate >= $2::date AND e.logdate < $3::date AND e.hours > 0
       AND (e.logdate < $4::date OR ${KL("e.createdat")} <= e.logdate + 3)
     GROUP BY 1, 2`, [liveFrom])));

  job(["evidence_added"], async () => put(counts, "evidence_added", await q(
    `SELECT ed.uploadedby AS staffid, EXTRACT(MONTH FROM ${KL("ed.uploadeddate")})::int AS m, COUNT(*)::int AS n
     FROM evidence_deliverable ed ${PEOPLE("ed.uploadedby")}
     WHERE ed.removedat IS NULL AND ${KL("ed.uploadeddate")} >= $2::date AND ${KL("ed.uploadeddate")} < $3::date
     GROUP BY 1, 2`)));

  job(["discussion_post"], async () => put(counts, "discussion_post", await q(
    `SELECT d.posted_by AS staffid, EXTRACT(MONTH FROM ${KL("d.created_at")})::int AS m, COUNT(*)::int AS n
     FROM wo_discussion d ${PEOPLE("d.posted_by")}
     WHERE ${KL("d.created_at")} >= $2::date AND ${KL("d.created_at")} < $3::date
     GROUP BY 1, 2`)));

  job(["cert_verified"], async () => put(counts, "cert_verified", await q(
    `SELECT c.staffid, EXTRACT(MONTH FROM c.issuedate)::int AS m, COUNT(*)::int AS n
     FROM certification c ${PEOPLE("c.staffid")}
     WHERE c.status = 'Verified' AND c.issuedate >= $2::date AND c.issuedate < $3::date
     GROUP BY 1, 2`)));

  job(["training_done"], async () => put(counts, "training_done", await q(
    `SELECT t.staffid, EXTRACT(MONTH FROM ${KL("t.updatedat")})::int AS m, COUNT(*)::int AS n
     FROM training_plan t ${PEOPLE("t.staffid")}
     WHERE t.status = 'Completed' AND ${KL("t.updatedat")} >= $2::date AND ${KL("t.updatedat")} < $3::date
     GROUP BY 1, 2`)));

  job(["skill_assessed"], async () => put(counts, "skill_assessed", await q(
    `SELECT a.staffid, EXTRACT(MONTH FROM ${KL("a.reviewedat")})::int AS m, COUNT(*)::int AS n
     FROM skill_self_assessment a ${PEOPLE("a.staffid")}
     WHERE a.status = 'Confirmed' AND ${KL("a.reviewedat")} >= $2::date AND ${KL("a.reviewedat")} < $3::date
     GROUP BY 1, 2`)));

  job(["it_quiz"], async () => put(counts, "it_quiz", await q(
    `SELECT a.staffid, EXTRACT(MONTH FROM ${KL("a.submittedat")})::int AS m, COUNT(*)::int AS n
     FROM it_knowledge_attempt a ${PEOPLE("a.staffid")}
     WHERE ${KL("a.submittedat")} >= $2::date AND ${KL("a.submittedat")} < $3::date
     GROUP BY 1, 2`)));

  job(["tender_won"], async () => put(counts, "tender_won", await q(
    `SELECT w.assignedto AS staffid, EXTRACT(MONTH FROM ${KL("w.tenderoutcomedate")})::int AS m, COUNT(*)::int AS n
     FROM csi_wo w ${PEOPLE("w.assignedto")}
     WHERE w.tenderoutcome = 'Won' AND ${KL("w.tenderoutcomedate")} >= $2::date AND ${KL("w.tenderoutcomedate")} < $3::date
     GROUP BY 1, 2`)));

  // Taking part in a tender: the owner of a closed "Tender / RFP" work order (the Opportunity Owner, the same
  // definition as the Tender OO leaderboard in Reports), counted in the month the work order closed.
  job(["tender_joined"], async () => put(counts, "tender_joined", await q(
    `SELECT w.assignedto AS staffid, EXTRACT(MONTH FROM c.d)::int AS m, COUNT(*)::int AS n
     FROM csi_wo w JOIN request_type rt ON rt.id = w.requesttypeid AND rt.typename = 'Tender / RFP' ${PEOPLE("w.assignedto")}
     ${CLOSED_ON}
     WHERE w.status = 'Closed' AND c.d >= $2::date AND c.d < $3::date
     GROUP BY 1, 2`)));

  await Promise.all(jobs);
  return counts;
}

// ── The recognition page ───────────────────────────────────────────────────

interface BoardEntry { rank: number; staffId: string; name: string; points: number; badges: number; isMe: boolean }

export async function getRecognition(
  session: AuthSession,
  input: { year?: number; month?: number; staffId?: string }
): Promise<Result<Record<string, unknown>>> {
  const now = currentPeriod();
  const year = input.year ?? now.year;
  const month = input.month ?? now.month;
  const manager = isManager(session);

  // HR may read Recognition (view only, like a staff member who is not ranked). HR sits in another department, so it
  // reads the department that has Recognition switched on instead of its own.
  let deptId = session.departmentId;
  if (session.role === "HR") {
    const on = await query<{ deptid: string }>(
      `SELECT rs.deptid FROM recognition_setting rs JOIN department d ON d.id = rs.deptid WHERE rs.enabled ORDER BY d.deptcode LIMIT 1`);
    if (!on.rows[0]) return done({ enabled: false, period: { year, month }, canSetup: false });
    deptId = on.rows[0].deptid;
  }

  const setting = await loadSetting(deptId);
  // Switched off: staff see nothing. The HOD and SVP can still look, to check the rules before switching on.
  if (!setting.enabled && !manager) return done({ enabled: false, period: { year, month }, canSetup: false });

  const [ruleRows, badgeRows, people] = await Promise.all([
    loadRules(), loadBadges(),
    query<{ id: string; name: string; roleName: string }>(
      `SELECT s.id, s.name, r.rolename AS "roleName"
       FROM staff s JOIN role r ON r.id = s.roleid
       WHERE s.deptid = $1 AND s.status = 'Active' AND r.rolecode NOT IN ('HOD', 'SVP')
       ORDER BY s.name`, [deptId]).then((r) => r.rows),
  ]);
  const rules = ruleRows.map(toRule);
  const badges = badgeRows.map(toBadge);

  // Events before "starts from" earn nothing; otherwise the whole of the year counts.
  const yearStart = `${year}-01-01`;
  const from = setting.startsFrom && setting.startsFrom > yearStart ? setting.startsFrom : yearStart;
  const liveFrom = setting.liveSince ?? todayKl();
  const counts = await loadCounts(deptId, from, `${year + 1}-01-01`, liveFrom, new Set(rules.filter((r) => r.active).map((r) => r.code)));

  const scores = new Map<string, PersonScore>(people.map((p) => [p.id, scorePerson(rules, badges, counts, p.id, month)]));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));

  const board = (key: "monthPoints" | "yearPoints"): BoardEntry[] =>
    rankPeople(people.map((p) => ({ staffId: p.id, name: p.name, points: scores.get(p.id)![key] }))).map((e) => ({
      rank: e.rank, staffId: e.staffId, name: nameOf.get(e.staffId)!, points: e.points,
      badges: scores.get(e.staffId)!.badges.filter((b) => b.earned).length,
      isMe: e.staffId === session.staffId,
    }));
  const monthBoard = board("monthPoints");
  const yearBoard = board("yearPoints");
  const top = (b: BoardEntry[]) => b.filter((e) => e.rank <= setting.topN);

  // Whose breakdown: your own. The HOD and SVP may open anyone's.
  let viewing = session.staffId;
  if (input.staffId && input.staffId !== session.staffId) {
    if (!manager) return fail(403, "You can only see your own breakdown");
    if (!scores.has(input.staffId)) return fail(404, "That person is not part of Recognition");
    viewing = input.staffId;
  }
  const mine = scores.get(viewing) ?? null;
  const at = (b: BoardEntry[]) => b.find((e) => e.staffId === viewing)?.rank ?? null;

  return done({
    enabled: setting.enabled,
    canSetup: session.role === "HOD",
    period: { year, month, startsFrom: setting.startsFrom },
    topN: setting.topN,
    participants: people.length,
    me: mine && {
      staffId: viewing, name: nameOf.get(viewing) ?? null, isSelf: viewing === session.staffId,
      monthPoints: mine.monthPoints, yearPoints: mine.yearPoints,
      monthRank: at(monthBoard), yearRank: at(yearBoard),
      breakdown: mine.breakdown, badges: mine.badges,
    },
    // The live rules, for the "How points are counted" panel. Every staff member may read them (they are not secret
    // and staff are entitled to know how they are scored), so this is separate from the HOD-only setup endpoint.
    howItWorks: {
      rules: rules.filter((r) => r.active && r.points > 0).map((r) => ({ code: r.code, label: r.label, description: r.description, points: r.points, monthlyCap: r.monthlyCap })),
      badges: badges.filter((b) => b.active && rules.some((r) => r.active && r.code === b.ruleCode)).map((b) => ({ code: b.code, name: b.name, emoji: b.emoji, description: b.description, scope: b.scope })),
      startsFrom: setting.startsFrom, liveSince: setting.liveSince, topN: setting.topN,
    },
    topMonth: top(monthBoard),
    topYear: top(yearBoard),
    // The full ranking and a person picker are for the HOD and SVP only.
    ...(manager ? { fullMonth: monthBoard, fullYear: yearBoard, people: people.map((p) => ({ staffId: p.id, name: p.name })) } : {}),
  });
}

// ── Setup (HOD) ────────────────────────────────────────────────────────────

export async function getRecognitionConfig(session: AuthSession): Promise<Result<Record<string, unknown>>> {
  if (!isManager(session)) return fail(403, "Only the HOD and the SVP can open Recognition setup");
  const [setting, rules, badges] = await Promise.all([loadSetting(session.departmentId), loadRules(), loadBadges()]);
  return done({
    setting,
    canEdit: session.role === "HOD",
    rules: rules.map((r) => ({ code: r.code, label: r.label, description: r.description, points: r.points, monthlyCap: r.monthlycap, active: r.active })),
    badges: badges.map((b) => ({ code: b.code, name: b.name, description: b.description.replace("{n}", String(b.threshold)), emoji: b.emoji, ruleCode: b.rulecode, threshold: b.threshold, scope: b.scope, active: b.active })),
  });
}

async function audit(session: AuthSession, entityId: string, field: string, oldValue: string | null, newValue: string) {
  await insertAuditEntry({ entityName: "RECOGNITION_CONFIG", entityId, action: "Update", fieldName: field, oldValue, newValue, performedBy: session.staffId });
}

export async function applyRecognitionConfig(session: AuthSession, op: RecognitionConfigOp): Promise<Result<{ saved: true }>> {
  if (session.role !== "HOD") return fail(403, "Only the HOD can change the Recognition rules");

  if (op.op === "setting.save") {
    const before = await loadSetting(session.departmentId);
    const res = await query<{ id: string }>(
      // livesince is set the first time Recognition is switched on and never moved afterwards.
      `INSERT INTO recognition_setting (deptid, enabled, topn, startsfrom, livesince)
       VALUES ($1, $2::boolean, $3, $4, CASE WHEN $2::boolean THEN $5::date END)
       ON CONFLICT (deptid) DO UPDATE SET enabled = EXCLUDED.enabled, topn = EXCLUDED.topn, startsfrom = EXCLUDED.startsfrom,
         livesince = COALESCE(recognition_setting.livesince, CASE WHEN EXCLUDED.enabled THEN $5::date END), updatedat = now()
       RETURNING id`,
      [session.departmentId, op.enabled, op.topN, op.startsFrom, todayKl()]);
    const id = res.rows[0].id;
    if (before.enabled !== op.enabled) await audit(session, id, "Recognition switched", before.enabled ? "on" : "off", op.enabled ? "on" : "off");
    if (before.topN !== op.topN) await audit(session, id, "Leaderboard size", String(before.topN), String(op.topN));
    if ((before.startsFrom ?? null) !== op.startsFrom) await audit(session, id, "Counts from", before.startsFrom, op.startsFrom ?? "1 January");
    return done({ saved: true });
  }

  if (op.op === "rule.save") {
    const cur = (await query<RuleRow>(`SELECT id, code, label, description, points, monthlycap, active FROM recognition_rule WHERE code = $1`, [op.code])).rows[0];
    if (!cur) return fail(404, "Rule not found");
    await query(`UPDATE recognition_rule SET points = $2, monthlycap = $3, active = $4, updatedat = now() WHERE code = $1`, [op.code, op.points, op.monthlyCap, op.active]);
    if (cur.points !== op.points) await audit(session, cur.id, `${cur.label}: points`, String(cur.points), String(op.points));
    if ((cur.monthlycap ?? null) !== op.monthlyCap) await audit(session, cur.id, `${cur.label}: monthly cap`, cur.monthlycap === null ? "none" : String(cur.monthlycap), op.monthlyCap === null ? "none" : String(op.monthlyCap));
    if (cur.active !== op.active) await audit(session, cur.id, `${cur.label}: active`, String(cur.active), String(op.active));
    return done({ saved: true });
  }

  const cur = (await query<BadgeRow>(`SELECT id, code, name, description, emoji, rulecode, threshold, scope, active FROM recognition_badge WHERE code = $1`, [op.code])).rows[0];
  if (!cur) return fail(404, "Badge not found");
  await query(`UPDATE recognition_badge SET threshold = $2, active = $3, updatedat = now() WHERE code = $1`, [op.code, op.threshold, op.active]);
  if (cur.threshold !== op.threshold) await audit(session, cur.id, `Badge ${cur.name}: threshold`, String(cur.threshold), String(op.threshold));
  if (cur.active !== op.active) await audit(session, cur.id, `Badge ${cur.name}: active`, String(cur.active), String(op.active));
  return done({ saved: true });
}
