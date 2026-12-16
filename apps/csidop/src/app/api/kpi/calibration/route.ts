import type { NextRequest } from "next/server";
import { requireKpiAuth } from "@/lib/auth/guards";
import { ok, internalError } from "@/lib/response";
import { listCycles } from "@/lib/repositories/kpi-config.repo";
import { listCalibration } from "@/lib/repositories/kpi-appraisal.repo";
import { respondFail } from "@/lib/kpi/respond";

// Every staff member's marks in one list, for the SVP to calibrate (edit) and the HOD to read.
// Saving a change goes through the normal appraisal scores route, so the same rules, reason and record apply.
export async function GET(request: NextRequest) {
  try {
    const session = await requireKpiAuth(request);
    if (session.role !== "SVP" && session.role !== "HOD") return respondFail({ ok: false, status: 403, message: "Only the SVP and the HOD can open the calibration screen" });
    const cycles = (await listCycles()).filter((c) => c.status !== "Draft");
    const asked = new URL(request.url).searchParams.get("cycleId");
    const chosen = cycles.find((c) => c.id === asked) ?? cycles.find((c) => c.status === "Open") ?? cycles[0] ?? null;
    if (!chosen) return ok({ cycles, cycleId: null, rows: [] });
    const result = await listCalibration(chosen.id, session);
    return result.ok ? ok({ cycles, cycleId: chosen.id, rows: result.value }) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[kpi/calibration] GET error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
