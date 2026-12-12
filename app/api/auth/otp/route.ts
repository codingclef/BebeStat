import { isExistingUserError, isOtpRateLimitError, normalizeEmail, parseAllowedEmails } from "@/lib/beta-auth";
import { hashInviteValue } from "@/lib/family-invite";
import { createAdminClient, createPublicClient, getServerConfig } from "@/lib/supabase-server";

type ErrorPayload = { ok: false; code: string };

function json(payload: { ok: true } | ErrorPayload, status: number) {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 1024) return json({ ok: false, code: "INVALID_EMAIL" }, 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, code: "INVALID_EMAIL" }, 400);
  }

  const email = normalizeEmail((body as { email?: unknown } | null)?.email);
  if (!email) return json({ ok: false, code: "INVALID_EMAIL" }, 400);

  const config = getServerConfig();
  if (!config) return json({ ok: false, code: "AUTH_NOT_READY" }, 503);

  const adminClient = createAdminClient(config);
  const isOwner = parseAllowedEmails(process.env.BEBESTAT_BETA_ALLOWED_EMAILS ?? process.env.HARUWA_BETA_ALLOWED_EMAILS).has(email);
  let isExistingMember = false;
  if (!isOwner) {
    const { data: memberRows, error: memberError } = await adminClient.rpc("bebestat_member_for_email", { p_email: email });
    if (memberError) return json({ ok: false, code: "AUTH_NOT_READY" }, 503);
    const member = Array.isArray(memberRows) ? memberRows[0] : memberRows;
    isExistingMember = Boolean(member?.user_id);
  }

  if (!isOwner && !isExistingMember) {
    if (!config.inviteSecret) return json({ ok: false, code: "AUTH_NOT_READY" }, 503);
    const invitedEmailHmac = hashInviteValue(config.inviteSecret, "email", email);
    const { data: invite, error: inviteError } = await adminClient
      .from("family_invites")
      .select("id")
      .eq("invited_email_hmac", invitedEmailHmac)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .limit(1)
      .maybeSingle();
    if (inviteError) return json({ ok: false, code: "AUTH_NOT_READY" }, 503);
    if (!invite) return json({ ok: false, code: "BETA_NOT_INVITED" }, 403);
  }

  const onboardingRole = isOwner ? "OWNER" : "INVITED_PARENT";
  const onboardingMetadata = { bebestat_onboarding: onboardingRole, haruwa_onboarding: onboardingRole };
  // An accepted member already has a confirmed Auth user and family row. Do
  // not require the consumed invite or make another admin mutation.
  if (!isExistingMember) {
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: onboardingMetadata,
    });
    if (createError && !isExistingUserError(createError.code)) return json({ ok: false, code: "ACCOUNT_PREPARE_FAILED" }, 502);

    if (!created?.user) {
      const { data: users, error: listError } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const existingUser = users?.users.find((user) => user.email?.toLowerCase() === email);
      if (listError || !existingUser) return json({ ok: false, code: "ACCOUNT_PREPARE_FAILED" }, 502);
      const { error: updateError } = await adminClient.auth.admin.updateUserById(existingUser.id, {
        app_metadata: { ...existingUser.app_metadata, ...onboardingMetadata },
      });
      if (updateError) return json({ ok: false, code: "ACCOUNT_PREPARE_FAILED" }, 502);
    }
  }

  const publicClient = createPublicClient(config);
  const { error: otpError } = await publicClient.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false },
  });

  if (otpError) {
    if (isOtpRateLimitError(otpError.code)) return json({ ok: false, code: "OTP_RATE_LIMIT" }, 429);
    return json({ ok: false, code: "OTP_SEND_FAILED" }, 502);
  }

  return json({ ok: true }, 200);
}
