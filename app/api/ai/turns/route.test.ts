import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerConfig: vi.fn(),
  adminClient: {
    auth: { getUser: vi.fn() },
    rpc: vi.fn(),
  },
  userClient: {},
  runAiTurn: vi.fn(),
}));

vi.mock("@/lib/supabase-server", () => ({
  getServerConfig: mocks.getServerConfig,
  createAdminClient: () => mocks.adminClient,
  createUserClient: () => mocks.userClient,
  readBearerToken: (request: Request) => request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null,
}));

vi.mock("@/lib/ai-turn-runner", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ai-turn-runner")>();
  return { ...original, runAiTurn: mocks.runAiTurn };
});

import { POST } from "./route";

function request(body: unknown) {
  return new Request("https://haruwa.example/api/ai/turns", {
    method: "POST",
    headers: {
      Authorization: "Bearer access-token",
      "Content-Type": "application/json",
      Origin: "https://haruwa.example",
    },
    body: JSON.stringify(body),
  });
}

const validBody = {
  threadId: "10000000-0000-4000-8000-000000000001",
  clientTurnId: "20000000-0000-4000-8000-000000000002",
  text: "최근 기록을 알려줘",
  locale: "ko-KR",
};

describe("POST /api/ai/turns", () => {
  beforeEach(() => {
    mocks.getServerConfig.mockReturnValue({
      supabaseUrl: "https://example.supabase.co",
      publishableKey: "public-key",
      serviceRoleKey: "service-key",
      inviteSecret: "invite-secret",
    });
    mocks.adminClient.auth.getUser.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
    mocks.runAiTurn.mockResolvedValue({ turnId: "turn-1", status: "COMPLETED", created: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("is a closed 404 and performs no auth or DB work by default", async () => {
    const response = await POST(request(validBody));

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ ok: false, code: "AI_NOT_AVAILABLE" });
    expect(mocks.getServerConfig).not.toHaveBeenCalled();
    expect(mocks.runAiTurn).not.toHaveBeenCalled();
  });

  it("runs only the mock path when all hidden flags are explicit", async () => {
    vi.stubEnv("HARUWA_AI_FEATURE_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_NEW_TURNS_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_PROVIDER", "mock");

    const response = await POST(request(validBody));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      turnId: "turn-1",
      status: "COMPLETED",
      created: true,
    });
    expect(mocks.runAiTurn).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ plan: expect.any(Function), answer: expect.any(Function) }),
      expect.objectContaining({
        userId: "user-1",
        threadId: validBody.threadId,
        clientTurnId: validBody.clientTurnId,
      }),
    );
  });

  it("rejects client-supplied IDs outside the fixed request contract", async () => {
    vi.stubEnv("HARUWA_AI_FEATURE_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_NEW_TURNS_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_PROVIDER", "mock");

    const response = await POST(request({ ...validBody, babyId: "attacker-selected-baby" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ ok: false, code: "AI_INVALID_REQUEST" });
    expect(mocks.runAiTurn).not.toHaveBeenCalled();
  });
});
