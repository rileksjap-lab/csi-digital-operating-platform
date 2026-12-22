import type { NextRequest } from "next/server";
import { getSession } from "@/lib/redis";
import { unauthorized, forbidden } from "@/lib/response";
import { verifySessionJwt } from "@/lib/auth/jwt";
import { query } from "@/lib/db/pool";
import { ROLE_CODE_MAP } from "@/lib/auth/session";
import { auditorMayCall, auditorMayRead, auditorView } from "@/lib/auth/auditor";
import type { AuthSession, Role, CapacityScope } from "@/lib/types/api";

export interface ScopeFilter {
  scope: CapacityScope;
  staffId: string;
  departmentId: string;
  subTeam: string | null;
}

export async function requireAuth(request: NextRequest): Promise<AuthSession> {
  let sessionId = request.headers.get("x-session-id");

  if (!sessionId) {
    const cookie = request.cookies.get("csidop_session")?.value;
    if (!cookie) throw unauthorized();
    const payload = await verifySessionJwt(cookie);
    if (!payload?.sid) throw unauthorized();
    sessionId = payload.sid;
  }

  const session = await getSession(sessionId);
  if (!session) throw unauthorized("Session expired or revoked");

  // The HR role is deliberately narrow: HR fills in its column of the KPI appraisal and nothing else.
  // Every API route starts here, so this one check keeps HR out of everything else, whatever role
  // mapping or department scope a route applies afterwards.
  if (session.role === "HR") {
    const path = request.nextUrl.pathname;
    if (!HR_ALLOWED_PREFIXES.some((p) => path.startsWith(p)) && !HR_ALLOWED_EXACT.includes(path)) {
      throw forbidden("The HR role can only use the KPI HR review and Recognition");
    }
  }

  // The Auditor reads everything and writes nothing. Refused here, before any route sees the request,
  // so it also covers routes added later.
  if (session.role === "Auditor") {
    if (!auditorMayCall(request.method, request.nextUrl.pathname)) {
      throw forbidden("Auditor accounts are read-only");
    }
    if (!auditorMayRead(request.nextUrl.pathname)) {
      throw forbidden("The Auditor role does not include this information");
    }
    return auditorView(session);
  }

  return session;
}

const HR_ALLOWED_PREFIXES = ["/api/kpi/hr-review"];
// Recognition is read-only for HR: the results endpoint only, never its setup (/api/recognition/config).
const HR_ALLOWED_EXACT = ["/api/recognition"];

/**
 * Like requireAuth, for the KPI module. Some people hold a higher system role
 * only for access (for example a Pre-Sales Executive who coordinates work orders
 * as a Team Lead). The KPI appraisal follows their real job, so when a KPI role
 * is set it replaces the role everywhere in the KPI module: their form, their
 * reviewer chain and who may set up, finalise or send to HR. It is read from the
 * database on each call, so changing it needs no new login.
 */
export async function requireKpiAuth(request: NextRequest): Promise<AuthSession> {
  const session = await requireAuth(request);
  if (session.readOnly) return session;
  const res = await query<{ rolecode: string | null }>(
    `SELECT kr.rolecode FROM staff s LEFT JOIN role kr ON kr.id = s.kpiroleid WHERE s.id = $1`,
    [session.staffId]
  );
  const code = res.rows[0]?.rolecode;
  if (!code) return session;
  return { ...session, roleCode: code, role: ROLE_CODE_MAP[code] ?? "TeamMember" };
}

/**
 * CMP fine-grained action guard (migration 038, cmp_role_capabilities).
 * Distinct from requireRole: module-level "can this role open CMP at all"
 * is ROLE_PERMISSION.modulecode='cmp' (checked by the frontend nav / can be
 * added here later if a route needs it); this checks a specific action
 * capability (approve_baseline, verify_evidence, ...) — see
 * docs/cmp-transformation/10_solution_design.md section 2 for the full
 * tracker-role -> CSIDOP-role -> capability mapping.
 *
 * Passes if the session's role holds ANY of the given capabilities (an
 * endpoint that accepts several qualifying capabilities, e.g.
 * manage_hierarchy OR manage_weights, lists both).
 */
export async function requireCmpCapability(
  session: AuthSession,
  ...capabilities: string[]
): Promise<void> {
  const result = await query<{ capability_code: string }>(
    `SELECT capability_code FROM cmp_role_capabilities
     WHERE role_id = $1 AND capability_code = ANY($2::varchar[])`,
    [session.roleId, capabilities]
  );
  if (result.rows.length === 0) {
    throw forbidden(
      `Role '${session.role}' lacks required CMP capability: ${capabilities.join(" or ")}`
    );
  }
}

export function requireRole(
  session: AuthSession,
  ...allowed: Role[]
): void {
  if (!allowed.includes(session.role)) {
    throw forbidden(
      `Role '${session.role}' is not permitted for this action`
    );
  }
}

export function buildScopeFilter(session: AuthSession): ScopeFilter {
  return {
    scope: session.capacityScope,
    staffId: session.staffId,
    departmentId: session.departmentId,
    subTeam: session.subTeam,
  };
}
