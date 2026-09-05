import { normalizeEmail } from "@/lib/beta-auth";
import { generateInviteCode, hashInviteValue } from "@/lib/family-invite";
import { createAdminClient, getServerConfig, readBearerToken } from "@/lib/supabase-server";

function json(payload: Record<string, unknown>, status: number) {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const accessToken = readBearerToken(request);
  const config = getServerConfig();
  if (!accessToken) return json({ ok: false, code: "AUTH_REQUIRED" }, 401);
  if (!config?.inviteSecret) return json({ ok: false, code: "INVITE_NOT_READY" }, 503);

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 1024) return json({ ok: false, code: "INVALID_EMAIL" }, 400);
  const body = await request.json().catch(() => null) as { email?: unknown } | null;
  const invitedEmail = normalizeEmail(body?.email);
  if (!invitedEmail) return json({ ok: false, code: "INVALID_EMAIL" }, 400);

  const adminClient = createAdminClient(config);
  const { data: auth, error: authError } = await adminClient.auth.getUser(accessToken);
  if (authError || !auth.user) return json({ ok: false, code: "AUTH_REQUIRED" }, 401);
  if (auth.user.email?.toLowerCase() === invitedEmail) return json({ ok: false, code: "CANNOT_INVITE_SELF" }, 400);

  const { data: membership, error: membershipError } = await adminClient
    .from("family_members")
    .select("family_id, role")
    .eq("user_id", auth.user.id)
    .limit(1)
    .maybeSingle();
  if (membershipError) return json({ ok: false, code: "INVITE_CREATE_FAILED" }, 502);
  if (!membership || membership.role !== "owner") return json({ ok: false, code: "OWNER_REQUIRED" }, 403);

  const { count, error: countError } = await adminClient
    .from("family_members")
    .select("user_id", { count: "exact", head: true })
    .eq("family_id", membership.family_id);
  if (countError) return json({ ok: false, code: "INVITE_CREATE_FAILED" }, 502);
  if ((count ?? 0) >= 2) return json({ ok: false, code: "FAMILY_FULL" }, 409);

  const code = generateInviteCode();
  const invitedEmailHmac = hashInviteValue(config.inviteSecret, "email", invitedEmail);
  const codeHash = hashInviteValue(config.inviteSecret, "code", code);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const { error: revokeError } = await adminClient
    .from("family_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("family_id", membership.family_id)
    .is("accepted_at", null)
    .is("revoked_at", null);
  if (revokeError) return json({ ok: false, code: "INVITE_CREATE_FAILED" }, 502);

  const { error: insertError } = await adminClient.from("family_invites").insert({
    family_id: membership.family_id,
    invited_email_hmac: invitedEmailHmac,
    code_hash: codeHash,
    expires_at: expiresAt,
    created_by: auth.user.id,
  });
  if (insertError) return json({ ok: false, code: "INVITE_CREATE_FAILED" }, 502);

  return json({ ok: true, code, expiresAt, invitedEmail }, 201);
}
