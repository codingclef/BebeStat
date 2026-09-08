import { aiError, aiJson, authenticateAiRequest, readAiMutationJson } from "@/lib/ai-api";
import { mockAiProvider } from "@/lib/ai-provider";
import { parseAiImageInput } from "@/lib/ai-image";
import { createOpenAiProvider } from "@/lib/openai-ai-provider";
import { SupabaseAiTurnStore } from "@/lib/ai-supabase-turn-store";
import {
  AI_RUNTIME_LIMITS,
  AiRuntimeError,
  assertAiNewTurnsEnabled,
  isAiLocale,
  isExactObject,
  isUuid,
} from "@/lib/ai-runtime";
import { runAiTurn } from "@/lib/ai-turn-runner";

export const maxDuration = 45;

export async function POST(request: Request) {
  try {
    const flags = assertAiNewTurnsEnabled();
    const body = await readAiMutationJson(request, AI_RUNTIME_LIMITS.imageRequestBodyBytes);
    if (!isExactObject(body, ["threadId", "clientTurnId", "text", "locale", "image"])
      || !isUuid(body.threadId)
      || !isUuid(body.clientTurnId)
      || typeof body.text !== "string"
      || body.text.trim().length < 1
      || body.text.length > AI_RUNTIME_LIMITS.userTextCharacters
      || !isAiLocale(body.locale)) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }
    const image = parseAiImageInput(body.image);

    const { user, adminClient } = await authenticateAiRequest(request);
    const provider = flags.provider === "openai"
      ? createOpenAiProvider({ apiKey: process.env.OPENAI_API_KEY ?? "" })
      : mockAiProvider;
    const result = await runAiTurn(
      new SupabaseAiTurnStore(adminClient),
      provider,
      {
        userId: user.id,
        threadId: body.threadId,
        clientTurnId: body.clientTurnId,
        userText: body.text,
        locale: body.locale,
        image,
      },
    );

    return aiJson({ ok: true, ...result }, result.created ? 201 : 200);
  } catch (error) {
    return aiError(error);
  }
}
