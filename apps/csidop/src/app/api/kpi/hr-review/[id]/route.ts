import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/guards";
import { ok, badRequest, zodError, internalError } from "@/lib/response";
import { getHrReview, saveHrRatings } from "@/lib/repositories/kpi-hr-review.repo";
import { respondFail } from "@/lib/kpi/respond";

const idSchema = z.string().uuid();

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAuth(request);
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return badRequest("Invalid appraisal id");
    const result = await getHrReview(id, session);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[kpi/hr-review/:id] GET error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}

const saveSchema = z.object({
  ratings: z.array(z.object({
    itemId: z.string().uuid(),
    rating: z.number().int().nullable(),
    comment: z.string().max(1000).nullable().optional(),
  })).min(1).max(40),
});

// Save HR's ratings (a draft; HR can come back). Completing is a separate step.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAuth(request);
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return badRequest("Invalid appraisal id");
    const parsed = saveSchema.safeParse(await request.json());
    if (!parsed.success) return zodError(parsed.error);
    const result = await saveHrRatings(id, session, parsed.data.ratings);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[kpi/hr-review/:id] PUT error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
