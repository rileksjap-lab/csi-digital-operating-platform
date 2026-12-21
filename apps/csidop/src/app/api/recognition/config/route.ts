import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/guards";
import { ok, zodError, internalError } from "@/lib/response";
import { applyRecognitionConfig, getRecognitionConfig } from "@/lib/repositories/recognition.repo";
import { recognitionConfigSchema } from "@/lib/validations/recognition.schema";
import { respondFail } from "@/lib/kpi/respond";

// Recognition setup. The HOD changes the rules; the SVP can read them.
export async function GET(request: NextRequest) {
  try {
    const session = await requireAuth(request);
    const result = await getRecognitionConfig(session);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[recognition/config] GET error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAuth(request);
    const parsed = recognitionConfigSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return zodError(parsed.error);
    const result = await applyRecognitionConfig(session, parsed.data);
    return result.ok ? ok(result.value) : respondFail(result);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[recognition/config] POST error", err);
    return internalError(request.headers.get("x-request-id") ?? "unknown");
  }
}
