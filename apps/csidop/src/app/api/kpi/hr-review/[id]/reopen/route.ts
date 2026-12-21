import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireKpiAuth } from "@/lib/auth/guards";
import { ok, badRequest, zodError, internalError } from "@/lib/response";
import { reopenHrReview } from "@/lib/repositories/kpi-hr-review.repo";
import { respondFail } from "@/lib/kpi/respond";

// The HOD or the SVP lets HR correct a completed review. A reason is required and goes to the audit log.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireKpiAuth(request);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return badRequest("Invalid appraisal id");
    const parsed = z.object({ reason: z.string().min(5).max(500) }).safeParse(await request.json());
    if (!parsed.success) return zodError(parsed.error);
    const result = await reopenHrReview(id, session, parsed.data.reason);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[kpi/hr-review/:id/reopen] POST error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
