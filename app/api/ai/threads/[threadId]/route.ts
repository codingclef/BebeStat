import {
  aiError,
  aiJson,
  authenticateAiRequest,
  readAiMutationJson,
  throwAiDatabaseError,
} from "@/lib/ai-api";
import { AiRuntimeError, assertAiFeatureEnabled, isExactObject, isUuid } from "@/lib/ai-runtime";

async function readThread(request: Request, threadId: string) {
  const { userClient } = await authenticateAiRequest(request);
  const { data: thread, error: threadError } = await userClient
    .from("ai_threads")
    .select("id, family_id, scope, baby_id, title, created_at, archived_at")
    .eq("id", threadId)
    .maybeSingle();
  if (threadError) throwAiDatabaseError(threadError);
  if (!thread) throw new AiRuntimeError("AI_ACCESS_DENIED", 403);

  const { data: messages, error: messagesError } = await userClient
    .from("ai_messages")
    .select("id, turn_id, role, content, created_at, evidence_claims")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true })
    .limit(100);
  if (messagesError) throwAiDatabaseError(messagesError);

  return {
    threadId: thread.id,
    familyId: thread.family_id,
    scope: thread.scope,
    babyId: thread.baby_id,
    title: thread.title,
    createdAt: thread.created_at,
    archivedAt: thread.archived_at,
    messages: (messages ?? []).map((message) => ({
      messageId: message.id,
      turnId: message.turn_id,
      role: message.role,
      content: message.content,
      createdAt: message.created_at,
      evidence: Array.isArray(message.evidence_claims) ? message.evidence_claims : [],
    })),
  };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  try {
    assertAiFeatureEnabled();
    const { threadId } = await params;
    if (!isUuid(threadId)) throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    return aiJson({ ok: true, thread: await readThread(request, threadId) });
  } catch (error) {
    return aiError(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  try {
    assertAiFeatureEnabled();
    const body = await readAiMutationJson(request);
    const { threadId } = await params;
    const archivesThread = isExactObject(body, ["archived"])
      && typeof body.archived === "boolean";
    const renamesThread = isExactObject(body, ["title"])
      && typeof body.title === "string"
      && body.title === body.title.trim()
      && body.title.length >= 1
      && body.title.length <= 40
      && !/[\u0000-\u001f\u007f-\u009f]/.test(body.title);
    if (!isUuid(threadId) || (!archivesThread && !renamesThread)) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }

    const { user, adminClient } = await authenticateAiRequest(request);
    if (renamesThread) {
      const { data, error } = await adminClient.rpc("bebestat_ai_set_thread_title", {
        p_user_id: user.id,
        p_thread_id: threadId,
        p_title: body.title,
      });
      if (error) throwAiDatabaseError(error);
      return aiJson({ ok: true, threadId, title: data });
    }

    const { data, error } = await adminClient.rpc("bebestat_ai_set_thread_archived", {
      p_user_id: user.id,
      p_thread_id: threadId,
      p_archived: body.archived,
    });
    if (error) throwAiDatabaseError(error);

    return aiJson({ ok: true, threadId, archivedAt: data });
  } catch (error) {
    return aiError(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  try {
    assertAiFeatureEnabled();
    const body = await readAiMutationJson(request);
    const { threadId } = await params;
    if (!isUuid(threadId) || !isExactObject(body, []) || Object.keys(body).length !== 0) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }

    const { user, adminClient } = await authenticateAiRequest(request);
    const { data, error } = await adminClient.rpc("bebestat_ai_delete_thread", {
      p_user_id: user.id,
      p_thread_id: threadId,
    });
    if (error) throwAiDatabaseError(error);

    return aiJson({ ok: true, deleted: data === true });
  } catch (error) {
    return aiError(error);
  }
}
