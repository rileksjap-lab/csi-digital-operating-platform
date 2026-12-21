import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/guards";
import { ok, badRequest, internalError } from "@/lib/response";
import { completeHrReview } from "@/lib/repositories/kpi-hr-review.repo";
import { respondFail } from "@/lib/kpi/respond";

// HR has rated every item and finishes its column. Locks the HR ratings until the HOD or SVP reopens them.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAuth(request);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return badRequest("Invalid appraisal id");
    const result = await completeHrReview(id, session);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[kpi/hr-review/:id/complete] POST error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
