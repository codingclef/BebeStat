import {
  aiError,
  aiJson,
  authenticateAiRequest,
  publicTurnErrorCode,
  throwAiDatabaseError,
} from "@/lib/ai-api";
import { AiRuntimeError, assertAiFeatureEnabled, isUuid } from "@/lib/ai-runtime";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ turnId: string }> },
) {
  try {
    assertAiFeatureEnabled();
    const { turnId } = await params;
    if (!isUuid(turnId)) throw new AiRuntimeError("AI_INVALID_REQUEST", 400);

    const { userClient } = await authenticateAiRequest(request);
    const { data: turn, error: turnError } = await userClient
      .from("ai_turns")
      .select("id, thread_id, status, as_of, locale, error_code, created_at, completed_at")
      .eq("id", turnId)
      .maybeSingle();
    if (turnError) throwAiDatabaseError(turnError);
    if (!turn) throw new AiRuntimeError("AI_ACCESS_DENIED", 403);

    let assistant: { content: string; createdAt: string; evidence: unknown[] } | null = null;
    if (turn.status === "COMPLETED") {
      const { data: message, error: messageError } = await userClient
        .from("ai_messages")
        .select("content, created_at, evidence_claims")
        .eq("turn_id", turnId)
        .eq("role", "ASSISTANT")
        .maybeSingle();
      if (messageError) throwAiDatabaseError(messageError);
      if (!message) throw new AiRuntimeError("AI_STATE_INVALID", 409);
      assistant = {
        content: message.content,
        createdAt: message.created_at,
        evidence: Array.isArray(message.evidence_claims) ? message.evidence_claims : [],
      };
    }

    return aiJson({
      ok: true,
      turn: {
        turnId: turn.id,
        threadId: turn.thread_id,
        status: turn.status,
        asOf: turn.as_of,
        locale: turn.locale,
        errorCode: publicTurnErrorCode(turn.error_code),
        createdAt: turn.created_at,
        completedAt: turn.completed_at,
        assistant,
        evidence: assistant?.evidence ?? [],
      },
    });
  } catch (error) {
    return aiError(error);
  }
}
