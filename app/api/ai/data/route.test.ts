import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerConfig: vi.fn(),
  adminClient: {
    auth: { getUser: vi.fn() },
    rpc: vi.fn(),
  },
}));

vi.mock("@/lib/supabase-server", () => ({
  getServerConfig: mocks.getServerConfig,
  createAdminClient: () => mocks.adminClient,
  createUserClient: vi.fn(),
  readBearerToken: (request: Request) => request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null,
}));

import { DELETE } from "./route";

function request(body: unknown) {
  return new Request("https://bebestat.example/api/ai/data", {
    method: "DELETE",
    headers: {
      Authorization: "Bearer access-token",
      "Content-Type": "application/json",
      Origin: "https://bebestat.example",
    },
    body: JSON.stringify(body),
  });
}

describe("AI user data deletion route", () => {
  beforeEach(() => {
    vi.stubEnv("BEBESTAT_AI_FEATURE_ENABLED", "true");
    vi.stubEnv("BEBESTAT_AI_PROVIDER", "mock");
    mocks.getServerConfig.mockReturnValue({
      supabaseUrl: "https://example.supabase.co",
      publishableKey: "public-key",
      serviceRoleKey: "service-key",
      inviteSecret: "invite-secret",
    });
    mocks.adminClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.adminClient.rpc.mockResolvedValue({ data: 3, error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("deletes only the authenticated user's AI data through the server RPC", async () => {
    const response = await DELETE(request({}));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, deletedThreads: 3 });
    expect(mocks.adminClient.rpc).toHaveBeenCalledWith("bebestat_ai_delete_user_data", {
      p_user_id: "user-1",
    });
  });

  it("rejects user-selected deletion targets before authentication", async () => {
    const response = await DELETE(request({ userId: "other-user" }));

    expect(response.status).toBe(400);
    expect(mocks.adminClient.auth.getUser).not.toHaveBeenCalled();
  });
});
