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

  it.each([
    ["ko", "하루의 수유 기록을 확인해 보세요."],
    ["ja", "하루の授乳記録を確認してみてください。"],
  ])("sends a %s one-hour push and records acceptance", async (locale, body) => {
    mocks.rpc.mockResolvedValue({ data: [{
      delivery_id: "delivery-1", subscription_id: "subscription-1", care_event_id: "11111111-1111-4111-8111-111111111111",
      baby_id: "baby-1", baby_name: "하루", endpoint: "https://push.example/1", p256dh: "key", auth: "auth", locale,
    }], error: null });
    const response = await POST(new Request("https://bebestat.example/api/internal/feeding-notifications", { method: "POST", headers: { Authorization: "Bearer cron-secret" } }));
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("claim_due_feeding_notifications_v2", { p_limit: 25 });
    expect(mocks.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "https://push.example/1" }),
      JSON.stringify({ title: locale === "ko" ? "BebeStat 수유 알림" : "BebeStat 授乳のお知らせ", body, babyId: "baby-1" }),
      expect.objectContaining({ TTL: 3600, urgency: "normal" }),
    );
    await expect(response.json()).resolves.toEqual({ ok: true, claimed: 1, accepted: 1 });
  });
});
