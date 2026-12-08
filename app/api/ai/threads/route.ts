import {
  aiError,
  aiJson,
  authenticateAiRequest,
  readAiMutationJson,
  throwAiDatabaseError,
} from "@/lib/ai-api";
import {
  AI_CONSENT_VERSION,
  AiRuntimeError,
  assertAiFeatureEnabled,
  assertAiNewTurnsEnabled,
  isAiThreadScope,
  isExactObject,
  isUuid,
} from "@/lib/ai-runtime";

export async function GET(request: Request) {
  try {
    assertAiFeatureEnabled();
    const { user, userClient } = await authenticateAiRequest(request);
    const { data, error } = await userClient
      .from("ai_threads")
      .select("id, family_id, scope, baby_id, title, created_at, archived_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throwAiDatabaseError(error);

    return aiJson({
      ok: true,
      threads: (data ?? []).map((thread) => ({
        threadId: thread.id,
        familyId: thread.family_id,
        scope: thread.scope,
        babyId: thread.baby_id,
        title: thread.title,
        createdAt: thread.created_at,
        archivedAt: thread.archived_at,
      })),
    });
  } catch (error) {
    return aiError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertAiNewTurnsEnabled();
    const body = await readAiMutationJson(request);
    if (!isExactObject(body, ["familyId", "scope", "babyId"])
      || !isUuid(body.familyId)
      || !isAiThreadScope(body.scope)) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }
    const babyId = body.babyId ?? null;
    if ((body.scope === "GENERAL" && babyId !== null)
      || (body.scope === "CHILD" && !isUuid(babyId))) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }

    const { user, adminClient } = await authenticateAiRequest(request);
    const { data, error } = await adminClient.rpc("bebestat_ai_create_thread_v2", {
      p_user_id: user.id,
      p_family_id: body.familyId,
      p_scope: body.scope,
      p_baby_id: babyId,
      p_consent_version: AI_CONSENT_VERSION,
    });
    if (error) throwAiDatabaseError(error);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throwAiDatabaseError(null);

    return aiJson({
      ok: true,
      thread: {
        threadId: row.thread_id,
        scope: row.scope,
        babyId: row.baby_id,
        createdAt: row.created_at,
      },
    }, 201);
  } catch (error) {
    return aiError(error);
  }
}
