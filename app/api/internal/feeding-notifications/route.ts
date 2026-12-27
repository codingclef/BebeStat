import { createHash, timingSafeEqual } from "node:crypto";
import { sendNotification, setVapidDetails } from "web-push";
import { createAdminClient, getServerConfig } from "@/lib/supabase-server";

type Claim = {
  delivery_id: string;
  subscription_id: string;
  baby_id: string;
  baby_name: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: "ko" | "ja";
};

function deliveryTopic(deliveryId: string) {
  if (typeof deliveryId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deliveryId)) return undefined;
  // The provider sees Topic in cleartext. Derive it from the random per-delivery ID, not the care event ID.
  return createHash("sha256")
    .update("bebestat:feeding-notification-topic:v1\0")
    .update(deliveryId.toLowerCase())
    .digest("hex")
    .slice(0, 32);
}

function json(payload: Record<string, unknown>, status: number) {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

function isAuthorizedCronRequest(authHeader: string | null, secret: string | undefined): boolean {
  if (!secret || !authHeader) return false;
  const actual = Buffer.from(authHeader, "utf8");
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function POST(request: Request) {
  const secret = process.env.BEBESTAT_NOTIFICATION_CRON_SECRET;
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), secret)) return json({ ok: false }, 401);
  const config = getServerConfig();
  if (!config) return json({ ok: false }, 503);
  const admin = createAdminClient(config);

  if (new URL(request.url).searchParams.get("cleanup") === "1") {
    const { data, error } = await admin.rpc("cleanup_feeding_notification_data", { p_limit: 500 });
    return error ? json({ ok: false }, 502) : json({ ok: true, result: data }, 200);
  }

  const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY;
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY;
  const subject = process.env.WEB_PUSH_SUBJECT;
  if (!publicKey || !privateKey || !subject) return json({ ok: false }, 503);
  setVapidDetails(subject, publicKey, privateKey);

  const { data, error } = await admin.rpc("claim_due_feeding_notifications_v2", { p_limit: 25 });
  if (error) return json({ ok: false }, 502);
  const claims = (data ?? []) as Claim[];
  const results: { claim: Claim; status: number; accepted: boolean }[] = [];

  for (let offset = 0; offset < claims.length; offset += 5) {
    const batch = claims.slice(offset, offset + 5);
    results.push(...await Promise.all(batch.map(async (claim) => {
      const title = claim.locale === "ja" ? "BebeStat 授乳のお知らせ" : "BebeStat 수유 알림";
      const body = claim.locale === "ja"
        ? `${claim.baby_name}の授乳記録を確認してみてください。`
        : `${claim.baby_name}의 수유 기록을 확인해 보세요.`;
      try {
        const topic = deliveryTopic(claim.delivery_id);
        const response = await sendNotification({
          endpoint: claim.endpoint,
          keys: { p256dh: claim.p256dh, auth: claim.auth },
        }, JSON.stringify({ title, body, babyId: claim.baby_id }), {
          TTL: 3600,
          urgency: "normal",
          ...(topic ? { topic } : {}),
          timeout: 5_000,
        });
        return { claim, status: response.statusCode, accepted: true };
      } catch (cause) {
        const status = typeof cause === "object" && cause && "statusCode" in cause ? Number(cause.statusCode) : 0;
        return { claim, status, accepted: false };
      }
    })));
  }

  const now = new Date().toISOString();
  const accepted = results.filter((result) => result.accepted).map((result) => result.claim.delivery_id);
  if (accepted.length) await admin.from("feeding_notification_deliveries").update({ status: "ACCEPTED", accepted_at: now }).in("id", accepted);
  const failedByStatus = Map.groupBy(results.filter((result) => !result.accepted), (result) => result.status);
  for (const [status, failed] of failedByStatus) {
    await admin.from("feeding_notification_deliveries").update({ status: "FAILED", status_code: status || null }).in("id", failed.map((result) => result.claim.delivery_id));
  }
  const expired = results.filter((result) => result.status === 404 || result.status === 410).map((result) => result.claim.subscription_id);
  if (expired.length) await admin.from("push_subscriptions").update({ disabled_at: now }).in("id", expired);

  return json({ ok: true, claimed: claims.length, accepted: accepted.length }, 200);
}
