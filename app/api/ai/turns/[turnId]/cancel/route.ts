import {
  aiError,
  aiJson,
  authenticateAiRequest,
  readAiMutationJson,
  throwAiDatabaseError,
} from "@/lib/ai-api";
import { AiRuntimeError, assertAiFeatureEnabled, isExactObject, isUuid } from "@/lib/ai-runtime";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ turnId: string }> },
) {
  try {
    assertAiFeatureEnabled();
    const body = await readAiMutationJson(request);
    if (!isExactObject(body, []) || Object.keys(body).length !== 0) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }
    const { turnId } = await params;
    if (!isUuid(turnId)) throw new AiRuntimeError("AI_INVALID_REQUEST", 400);

    const { user, adminClient } = await authenticateAiRequest(request);
    const { data, error } = await adminClient.rpc("bebestat_ai_cancel_turn", {
      p_user_id: user.id,
      p_turn_id: turnId,
    });
    if (error) throwAiDatabaseError(error);

    return aiJson({ ok: true, turnId, status: data });
  } catch (error) {
    return aiError(error);
  }
}
