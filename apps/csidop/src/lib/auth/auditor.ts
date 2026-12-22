import { query } from "@/lib/db/pool";
import type { AuthSession } from "@/lib/types/api";

// The Auditor role: sees every module, changes nothing.
// Reading: the Auditor is given the HOD's view of the CSI department, so every existing screen and
// report works without its own Auditor rule. Writing: refused for every request that is not a read.

/** Requests an Auditor may make. Reads, plus building a report file (a POST that writes nothing). */
export function auditorMayCall(method: string, pathname: string): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  return method === "POST" && pathname === "/api/reports";
}

// What stays closed even for reading:
//  * KPI appraisal (the whole module: forms, HR report and review, calibration, setup). Only the
//    Work Performance figures (/api/kpi and its targets), which come from work orders, are open.
//  * Admin configuration that has nothing to do with an audit. Open: the audit log and who has access
//    (staff, roles, departments, role permissions).
const AUDITOR_ADMIN = ["/api/admin/audit-log", "/api/admin/staff", "/api/admin/roles", "/api/admin/departments", "/api/admin/permissions"];

export function auditorMayRead(pathname: string): boolean {
  const under = (base: string) => pathname === base || pathname.startsWith(base + "/");
  if (under("/api/kpi")) return pathname === "/api/kpi" || pathname === "/api/kpi/targets";
  if (under("/api/admin")) return AUDITOR_ADMIN.some(under);
  return true;
}

/** Audit log entries that carry appraisal marks or outcomes, hidden from the Auditor. */
export const AUDITOR_HIDDEN_AUDIT = ["KPI_APPRAISAL", "KPI_CYCLE", "KPI_TEMPLATE"];

/** The Auditor's session as used for reading. Keeps their own identity (staffId, name). */
export async function auditorView(session: AuthSession): Promise<AuthSession> {
  const res = await query<{ roleid: string; deptid: string }>(
    `SELECT r.id AS "roleid", d.id AS "deptid" FROM role r, department d WHERE r.rolecode = 'HOD' AND d.deptcode = 'CSI'`
  );
  if (!res.rows[0]) throw new Error("Auditor view needs the HOD role and the CSI department");
  return {
    ...session,
    role: "HOD",
    roleCode: "HOD",
    roleId: res.rows[0].roleid,
    departmentId: res.rows[0].deptid,
    deptCode: "CSI",
    subTeam: null,
    capacityScope: "Department",
    systemConfigFlag: true,
    readOnly: true,
  };
}
