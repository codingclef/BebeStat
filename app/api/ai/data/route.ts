import {
  aiError,
  aiJson,
  authenticateAiRequest,
  readAiMutationJson,
  throwAiDatabaseError,
} from "@/lib/ai-api";
import { AiRuntimeError, assertAiFeatureEnabled, isExactObject } from "@/lib/ai-runtime";

export async function DELETE(request: Request) {
  try {
    assertAiFeatureEnabled();
    const body = await readAiMutationJson(request);
    if (!isExactObject(body, []) || Object.keys(body).length !== 0) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }

    const { user, adminClient } = await authenticateAiRequest(request);
    const { data, error } = await adminClient.rpc("bebestat_ai_delete_user_data", {
      p_user_id: user.id,
    });
    if (error) throwAiDatabaseError(error);

    return aiJson({ ok: true, deletedThreads: Number(data ?? 0) });
  } catch (error) {
    return aiError(error);
  }
}
