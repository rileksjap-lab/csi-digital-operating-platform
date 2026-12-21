import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/guards";
import { ok, badRequest, internalError } from "@/lib/response";
import { listHrReview } from "@/lib/repositories/kpi-hr-review.repo";
import { respondFail } from "@/lib/kpi/respond";

// The appraisals the HOD has sent to HR, and where HR is with each one. HR only.
export async function GET(request: NextRequest) {
  try {
    const session = await requireAuth(request);
    const cycleId = new URL(request.url).searchParams.get("cycleId") ?? undefined;
    if (cycleId && !z.string().uuid().safeParse(cycleId).success) return badRequest("Invalid cycleId");
    const result = await listHrReview(session, cycleId);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[kpi/hr-review] GET error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
