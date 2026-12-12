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
  isAiLocale,
  isExactObject,
} from "@/lib/ai-runtime";

export async function GET(request: Request) {
  try {
    assertAiFeatureEnabled();
    const { user, userClient } = await authenticateAiRequest(request);
    const { data, error } = await userClient
      .from("ai_user_consents")
      .select("consent_version, locale, accepted_at, revoked_at")
      .eq("user_id", user.id)
      .eq("consent_version", AI_CONSENT_VERSION)
      .maybeSingle();
    if (error) throwAiDatabaseError(error);

    return aiJson({
      ok: true,
      requiredVersion: AI_CONSENT_VERSION,
      consent: data ? {
        version: data.consent_version,
        locale: data.locale,
        acceptedAt: data.accepted_at,
        revokedAt: data.revoked_at,
        active: data.revoked_at === null,
      } : null,
    });
  } catch (error) {
    return aiError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertAiFeatureEnabled();
    const body = await readAiMutationJson(request);
    if (!isExactObject(body, ["locale"]) || !isAiLocale(body.locale)) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }
    const { user, adminClient } = await authenticateAiRequest(request);
    const { data, error } = await adminClient.rpc("bebestat_ai_upsert_consent", {
      p_user_id: user.id,
      p_consent_version: AI_CONSENT_VERSION,
      p_locale: body.locale,
    });
    if (error) throwAiDatabaseError(error);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throwAiDatabaseError(null);

    return aiJson({
      ok: true,
      consent: {
        version: row.consent_version,
        locale: row.locale,
        acceptedAt: row.accepted_at,
        revokedAt: row.revoked_at,
        active: row.revoked_at === null,
      },
    });
  } catch (error) {
    return aiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertAiFeatureEnabled();
    const body = await readAiMutationJson(request);
    if (!isExactObject(body, []) || Object.keys(body).length !== 0) {
      throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
    }
    const { user, adminClient } = await authenticateAiRequest(request);
    const { data, error } = await adminClient.rpc("bebestat_ai_revoke_consent", {
      p_user_id: user.id,
      p_consent_version: AI_CONSENT_VERSION,
    });
    if (error) throwAiDatabaseError(error);

    return aiJson({ ok: true, revoked: Boolean(data) });
  } catch (error) {
    return aiError(error);
  }
}
