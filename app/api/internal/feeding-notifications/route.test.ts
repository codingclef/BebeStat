import { createECDH } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("web-push", () => ({ sendNotification: mocks.sendNotification, setVapidDetails: mocks.setVapidDetails }));
vi.mock("@/lib/supabase-server", () => ({
  getServerConfig: () => ({ supabaseUrl: "https://example.supabase.co", publishableKey: "public", serviceRoleKey: "service" }),
  createAdminClient: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));

import { POST } from "./route";

const eventId = "11111111-1111-4111-8111-111111111111";
const deliveryId = "be100000-0000-4000-8000-000000000001";
const deliveryTopic = "2c7602ef509eeb1f9ad3b2bc91ea5bad";
const legacyTopic = eventId.replaceAll("-", "");
const claim = {
  delivery_id: deliveryId, subscription_id: "subscription-1", care_event_id: eventId,
  baby_id: "baby-1", baby_name: "하루", endpoint: "https://push.example.invalid/1", p256dh: "key", auth: "auth",
};

function sendClaims(claims: unknown[]) {
  mocks.rpc.mockResolvedValue({ data: claims, error: null });
  return POST(new Request("https://bebestat.example/api/internal/feeding-notifications", {
    method: "POST",
    headers: { Authorization: "Bearer cron-secret" },
  }));
}

describe("feeding notification sender", () => {
  beforeEach(() => {
    vi.stubEnv("BEBESTAT_NOTIFICATION_CRON_SECRET", "cron-secret");
    vi.stubEnv("NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY", "public-key");
    vi.stubEnv("WEB_PUSH_PRIVATE_KEY", "private-key");
    vi.stubEnv("WEB_PUSH_SUBJECT", "https://bebestat.example");
    const query = { in: vi.fn().mockResolvedValue({ error: null }) };
    mocks.from.mockReturnValue({ update: vi.fn().mockReturnValue(query) });
    mocks.sendNotification.mockResolvedValue({ statusCode: 201 });
  });

  afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

  it("rejects callers without the private cron secret", async () => {
    const response = await POST(new Request("https://bebestat.example/api/internal/feeding-notifications", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects wrong-length, same-length wrong, and missing-env secrets", async () => {
    const wrongLength = await POST(new Request("https://bebestat.example/api/internal/feeding-notifications", {
      method: "POST",
      headers: { Authorization: "Bearer short" },
    }));
    expect(wrongLength.status).toBe(401);

    const sameLengthWrong = await POST(new Request("https://bebestat.example/api/internal/feeding-notifications", {
      method: "POST",
      headers: { Authorization: "Bearer cron-secreX" },
    }));
    expect(sameLengthWrong.status).toBe(401);

    vi.stubEnv("BEBESTAT_NOTIFICATION_CRON_SECRET", "");
    const missingSecret = await POST(new Request("https://bebestat.example/api/internal/feeding-notifications", {
      method: "POST",
      headers: { Authorization: "Bearer " },
    }));
    expect(missingSecret.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["ko", "하루의 수유 기록을 확인해 보세요."],
    ["ja", "하루の授乳記録を確認してみてください。"],
  ])("sends a %s one-hour push and records acceptance", async (locale, body) => {
    const response = await sendClaims([{ ...claim, locale }]);
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("claim_due_feeding_notifications_v2", { p_limit: 25 });
    expect(mocks.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: claim.endpoint }),
      JSON.stringify({ title: locale === "ko" ? "BebeStat 수유 알림" : "BebeStat 授乳のお知らせ", body, babyId: "baby-1" }),
      expect.objectContaining({ TTL: 3600, urgency: "normal", timeout: 5_000, topic: deliveryTopic }),
    );
    await expect(response.json()).resolves.toEqual({ ok: true, claimed: 1, accepted: 1 });
  });

  it("keeps the Topic stable for the same claim and separate for other deliveries", async () => {
    await sendClaims([
      { ...claim, locale: "ko" },
      { ...claim, locale: "ko", delivery_id: "be100000-0000-4000-8000-000000000002", subscription_id: "subscription-2", endpoint: "https://push.example.invalid/2" },
      { ...claim, locale: "ko", delivery_id: "be100000-0000-4000-8000-000000000003", care_event_id: "22222222-2222-4222-8222-222222222222" },
    ]);
    // Repeat the same synthetic claim solely to check derivation; this does not emulate a second DB claim.
    await sendClaims([{ ...claim, locale: "ja", delivery_id: deliveryId.toUpperCase(), baby_name: "sample" }]);
    expect(mocks.sendNotification.mock.calls.map(([, , options]) => options.topic)).toEqual([
      deliveryTopic,
      "f52091fde778c5bd27478612f78bb200",
      "c99f9db7ea6a7bb7f2012dc2f4e48f71",
      deliveryTopic,
    ]);
  });

  it("omits Topic for a malformed claim without failing the batch", async () => {
    const response = await sendClaims([
      { ...claim, delivery_id: eventId.replace("4111", "1111"), locale: "ko" },
      { ...claim, locale: "ja" },
    ]);
    expect(mocks.sendNotification.mock.calls[0][2]).not.toHaveProperty("topic");
    expect(mocks.sendNotification.mock.calls[1][2].topic).toBe(deliveryTopic);
    await expect(response.json()).resolves.toEqual({ ok: true, claimed: 2, accepted: 2 });
  });

  it("changes only the Topic when constructing a real encrypted request offline", async () => {
    const { generateRequestDetails } = await vi.importActual<typeof import("web-push")>("web-push");
    const recipient = createECDH("prime256v1");
    recipient.setPrivateKey(Buffer.alloc(32, 1)); // synthetic fixture, never used over the network
    const keys = { p256dh: recipient.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") };
    await sendClaims([{ ...claim, ...keys, locale: "ko" }]);
    const [subscription, payload, options] = mocks.sendNotification.mock.calls[0] as [
      import("web-push").PushSubscription, string, import("web-push").RequestOptions,
    ];
    const before = generateRequestDetails(subscription, payload, { ...options, topic: legacyTopic });
    const after = generateRequestDetails(subscription, payload, options);
    expect(after).toMatchObject({ endpoint: before.endpoint, timeout: 5_000, method: before.method });
    expect(after.headers).toEqual({ ...before.headers, Topic: deliveryTopic });
    expect(String(after.headers.Topic)).toMatch(/^[0-9a-f]{32}$/);
    expect(after.headers.Topic).not.toBe(legacyTopic);
    expect(after.body).toBeInstanceOf(Buffer);
    expect(after.body).toHaveLength(before.body.length);
    expect(payload).toBe(JSON.stringify({ title: "BebeStat 수유 알림", body: "하루의 수유 기록을 확인해 보세요.", babyId: "baby-1" }));
  });
});
