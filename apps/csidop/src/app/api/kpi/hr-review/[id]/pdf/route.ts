import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/guards";
import { badRequest, internalError } from "@/lib/response";
import { getHrReviewPdf } from "@/lib/repositories/kpi-hr-review.repo";
import { respondFail } from "@/lib/kpi/respond";

// The printable appraisal form for HR: the same PDF the HOD sends to HR by email, now with HR's column filled in.
// Only for HR, only for an appraisal sent to HR, and only once HR has completed its review.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAuth(request);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return badRequest("Invalid appraisal id");
    const result = await getHrReviewPdf(id, session);
    if (!result.ok) return respondFail(result);
    return new Response(new Uint8Array(result.value.pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${result.value.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[kpi/hr-review/:id/pdf] GET error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
