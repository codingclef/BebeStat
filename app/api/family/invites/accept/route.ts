import { normalizeEmail } from "@/lib/beta-auth";
import { hashInviteValue, normalizeInviteCode } from "@/lib/family-invite";
import { createAdminClient, createUserClient, getServerConfig, readBearerToken } from "@/lib/supabase-server";

function json(payload: Record<string, unknown>, status: number) {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const accessToken = readBearerToken(request);
  const config = getServerConfig();
  if (!accessToken) return json({ ok: false, code: "AUTH_REQUIRED" }, 401);
  if (!config?.inviteSecret) return json({ ok: false, code: "INVITE_NOT_READY" }, 503);

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 1024) return json({ ok: false, code: "INVALID_INVITE_CODE" }, 400);
  const body = await request.json().catch(() => null) as { code?: unknown } | null;
  const code = normalizeInviteCode(body?.code);
  if (!code) return json({ ok: false, code: "INVALID_INVITE_CODE" }, 400);

  const adminClient = createAdminClient(config);
  const { data: auth, error: authError } = await adminClient.auth.getUser(accessToken);
  const email = normalizeEmail(auth.user?.email);
  if (authError || !auth.user || !email) return json({ ok: false, code: "AUTH_REQUIRED" }, 401);

  const invitedEmailHmac = hashInviteValue(config.inviteSecret, "email", email);
  const codeHash = hashInviteValue(config.inviteSecret, "code", code);
  const userClient = createUserClient(config, accessToken);
  const { data, error } = await userClient.rpc("accept_family_invite", {
    p_invited_email_hmac: invitedEmailHmac,
    p_code_hash: codeHash,
  });
  if (error) {
    const knownCode = error.message.includes("ALREADY_IN_ANOTHER_FAMILY")
      ? "ALREADY_IN_ANOTHER_FAMILY"
      : error.message.includes("FAMILY_FULL")
        ? "FAMILY_FULL"
        : "INVITE_INVALID_OR_EXPIRED";
    return json({ ok: false, code: knownCode }, knownCode === "INVITE_INVALID_OR_EXPIRED" ? 400 : 409);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return json({ ok: false, code: "INVITE_ACCEPT_FAILED" }, 502);
  return json({ ok: true, familyId: String(row.family_id), role: row.member_role }, 200);
}
