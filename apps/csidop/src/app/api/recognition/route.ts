import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/guards";
import { ok, zodError, internalError } from "@/lib/response";
import { getRecognition } from "@/lib/repositories/recognition.repo";
import { recognitionQuerySchema } from "@/lib/validations/recognition.schema";
import { respondFail } from "@/lib/kpi/respond";

// Points, badges and the leaderboard for the caller's department. Everyone in the
// department can read it (once the HOD has switched Recognition on); the repository
// decides what each role may see.
export async function GET(request: NextRequest) {
  try {
    const session = await requireAuth(request);
    const sp = request.nextUrl.searchParams;
    const parsed = recognitionQuerySchema.safeParse({
      year: sp.get("year") ?? undefined, month: sp.get("month") ?? undefined, staffId: sp.get("staffId") ?? undefined,
    });
    if (!parsed.success) return zodError(parsed.error);
    const result = await getRecognition(session, parsed.data);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[recognition] GET error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
