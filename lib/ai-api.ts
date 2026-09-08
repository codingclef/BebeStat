import {
  createAdminClient,
  createUserClient,
  getServerConfig,
  readBearerToken,
} from "@/lib/supabase-server";
import { AiStoreError } from "@/lib/ai-supabase-turn-store";
import {
  AI_RUNTIME_LIMITS,
  AiRuntimeError,
  type AiPublicErrorCode,
} from "@/lib/ai-runtime";

type DatabaseError = { code?: string; message?: string } | null;

export function aiJson(payload: Record<string, unknown>, status = 200) {
  return Response.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function aiError(error: unknown) {
  const runtimeError = toAiRuntimeError(error);
  return aiJson({ ok: false, code: runtimeError.code }, runtimeError.status);
}

export async function authenticateAiRequest(request: Request) {
  const accessToken = readBearerToken(request);
  if (!accessToken) throw new AiRuntimeError("AI_AUTH_REQUIRED", 401);

  const config = getServerConfig();
  if (!config) throw new AiRuntimeError("AI_UNAVAILABLE", 503);

  const adminClient = createAdminClient(config);
  const { data, error } = await adminClient.auth.getUser(accessToken);
  if (error || !data.user) throw new AiRuntimeError("AI_AUTH_REQUIRED", 401);

  return {
    user: data.user,
    adminClient,
    userClient: createUserClient(config, accessToken),
  };
}

export async function readAiMutationJson(
  request: Request,
  maxBytes: number = AI_RUNTIME_LIMITS.requestBodyBytes,
): Promise<unknown> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") throw new AiRuntimeError("AI_REQUEST_REJECTED", 415);

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    throw new AiRuntimeError("AI_REQUEST_REJECTED", 403);
  }
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AiRuntimeError("AI_REQUEST_REJECTED", 403);
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new AiRuntimeError("AI_INVALID_REQUEST", 413);
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new AiRuntimeError("AI_INVALID_REQUEST", 413);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
  }
}

export function throwAiDatabaseError(error: DatabaseError): never {
  throw toAiRuntimeError(error);
}

function hasDatabaseReason(error: DatabaseError, reason: string) {
  return typeof error?.message === "string" && error.message.includes(reason);
}

function fromDatabaseError(error: DatabaseError) {
  if (hasDatabaseReason(error, "AI_CONSENT_REQUIRED")) {
    return new AiRuntimeError("AI_CONSENT_REQUIRED", 403);
  }

  switch (error?.code) {
    case "42501":
    case "PGRST116":
      return new AiRuntimeError("AI_ACCESS_DENIED", 403);
    case "22023":
      return new AiRuntimeError("AI_INVALID_REQUEST", 400);
    case "55P03":
      return new AiRuntimeError("AI_TURN_IN_PROGRESS", 409);
    case "54000":
      return new AiRuntimeError("AI_LIMIT_REACHED", 429);
    case "55000":
    case "23514":
    case "23505":
      return new AiRuntimeError("AI_STATE_INVALID", 409);
    default:
      return new AiRuntimeError("AI_UNAVAILABLE", 503);
  }
}

function toAiRuntimeError(error: unknown): AiRuntimeError {
  if (error instanceof AiRuntimeError) return error;
  if (error instanceof AiStoreError) return fromDatabaseError({ code: error.databaseCode ?? undefined });
  if (typeof error === "object" && error !== null && ("code" in error || "message" in error)) {
    const databaseError = error as { code?: string; message?: string };
    return fromDatabaseError(databaseError);
  }
  return new AiRuntimeError("AI_UNAVAILABLE", 503);
}

export function assertNoExtraFields(value: Record<string, unknown>, fields: readonly string[]) {
  if (Object.keys(value).some((key) => !fields.includes(key))) {
    throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
  }
}

export function publicTurnErrorCode(value: unknown): AiPublicErrorCode | null {
  if (typeof value !== "string") return null;
  const allowlist = new Set<AiPublicErrorCode>([
    "AI_INVALID_REQUEST",
    "AI_ACCESS_DENIED",
    "AI_CONSENT_REQUIRED",
    "AI_TURN_IN_PROGRESS",
    "AI_LIMIT_REACHED",
    "AI_STATE_INVALID",
    "AI_PROVIDER_TIMEOUT",
    "AI_PROVIDER_FAILED",
    "AI_UNAVAILABLE",
  ]);
  return allowlist.has(value as AiPublicErrorCode) ? value as AiPublicErrorCode : "AI_UNAVAILABLE";
}
