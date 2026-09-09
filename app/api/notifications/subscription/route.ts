import { createAdminClient, getServerConfig, readBearerToken } from "@/lib/supabase-server";

type SubscriptionBody = {
  familyId?: unknown;
  endpoint?: unknown;
  p256dh?: unknown;
  auth?: unknown;
  locale?: unknown;
};

function json(payload: Record<string, unknown>, status: number) {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

function validBody(body: SubscriptionBody | null) {
  if (!body || typeof body.familyId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.familyId)) return null;
  if (typeof body.endpoint !== "string" || body.endpoint.length > 2048 || !body.endpoint.startsWith("https://")) return null;
  if (typeof body.p256dh !== "string" || body.p256dh.length < 1 || body.p256dh.length > 256) return null;
  if (typeof body.auth !== "string" || body.auth.length < 1 || body.auth.length > 256) return null;
  if (body.locale !== "ko" && body.locale !== "ja") return null;
  return body as { familyId: string; endpoint: string; p256dh: string; auth: string; locale: "ko" | "ja" };
}

async function authenticate(request: Request) {
  const config = getServerConfig();
  const token = readBearerToken(request);
  if (!config || !token) return null;
  const admin = createAdminClient(config);
  const { data, error } = await admin.auth.getUser(token);
  return error || !data.user ? null : { admin, user: data.user };
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 5_000) return json({ ok: false, code: "INVALID_SUBSCRIPTION" }, 400);
  const body = validBody(await request.json().catch(() => null));
  if (!body) return json({ ok: false, code: "INVALID_SUBSCRIPTION" }, 400);
  const auth = await authenticate(request);
  if (!auth) return json({ ok: false, code: "AUTH_REQUIRED" }, 401);

  const { data: membership, error: membershipError } = await auth.admin
    .from("family_members")
    .select("family_id")
    .eq("family_id", body.familyId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membershipError) return json({ ok: false, code: "SUBSCRIPTION_FAILED" }, 502);
  if (!membership) return json({ ok: false, code: "FAMILY_REQUIRED" }, 403);

  const { data: existing, error: existingError } = await auth.admin.from("push_subscriptions")
    .select("user_id")
    .eq("endpoint", body.endpoint)
    .maybeSingle();
  if (existingError) return json({ ok: false, code: "SUBSCRIPTION_FAILED" }, 502);
  if (existing && existing.user_id !== auth.user.id) return json({ ok: false, code: "SUBSCRIPTION_CONFLICT" }, 409);

  const now = new Date().toISOString();
  const { error } = await auth.admin.from("push_subscriptions").upsert({
    family_id: body.familyId,
    user_id: auth.user.id,
    endpoint: body.endpoint,
    p256dh: body.p256dh,
    auth: body.auth,
    locale: body.locale,
    enabled_at: now,
    disabled_at: null,
  }, { onConflict: "endpoint" });
  return error ? json({ ok: false, code: "SUBSCRIPTION_FAILED" }, 502) : json({ ok: true }, 200);
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => null) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string" || body.endpoint.length > 2048) return json({ ok: false, code: "INVALID_SUBSCRIPTION" }, 400);
  const auth = await authenticate(request);
  if (!auth) return json({ ok: false, code: "AUTH_REQUIRED" }, 401);

  const { error } = await auth.admin.from("push_subscriptions")
    .update({ disabled_at: new Date().toISOString() })
    .eq("endpoint", body.endpoint)
    .eq("user_id", auth.user.id);
  return error ? json({ ok: false, code: "SUBSCRIPTION_FAILED" }, 502) : json({ ok: true }, 200);
}
