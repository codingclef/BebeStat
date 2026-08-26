import { createClient } from "@supabase/supabase-js";
import { isExistingUserError, isOtpRateLimitError, normalizeEmail, parseAllowedEmails } from "@/lib/beta-auth";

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

  const allowedEmails = parseAllowedEmails(process.env.HARUWA_BETA_ALLOWED_EMAILS);
  if (!allowedEmails.has(email)) return json({ ok: false, code: "BETA_NOT_INVITED" }, 403);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !publishableKey || !serviceRoleKey) return json({ ok: false, code: "AUTH_NOT_READY" }, 503);

  const authOptions = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
  const adminClient = createClient(supabaseUrl, serviceRoleKey, authOptions);
  const { error: createError } = await adminClient.auth.admin.createUser({ email, email_confirm: true });
  if (createError && !isExistingUserError(createError.code)) return json({ ok: false, code: "ACCOUNT_PREPARE_FAILED" }, 502);

  const publicClient = createClient(supabaseUrl, publishableKey, authOptions);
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
