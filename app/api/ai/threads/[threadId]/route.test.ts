import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerConfig: vi.fn(),
  adminClient: {
    auth: { getUser: vi.fn() },
    rpc: vi.fn(),
  },
  userClient: { from: vi.fn() },
}));

vi.mock("@/lib/supabase-server", () => ({
  getServerConfig: mocks.getServerConfig,
  createAdminClient: () => mocks.adminClient,
  createUserClient: () => mocks.userClient,
  readBearerToken: (request: Request) => request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null,
}));

import { DELETE, GET, PATCH } from "./route";

const threadId = "10000000-0000-4000-8000-000000000001";
const context = { params: Promise.resolve({ threadId }) };

function request(method: "PATCH" | "DELETE", body: unknown) {
  return new Request(`https://bebestat.example/api/ai/threads/${threadId}`, {
    method,
    headers: {
      Authorization: "Bearer access-token",
      "Content-Type": "application/json",
      Origin: "https://bebestat.example",
    },
    body: JSON.stringify(body),
  });
}

describe("AI thread management route", () => {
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
  });

  it("returns only the authenticated user's visible thread and messages", async () => {
    const threadQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: threadId,
          family_id: "family-1",
          scope: "GENERAL",
          baby_id: null,
          title: "밤중 수유 질문",
          created_at: "2026-09-03T01:00:00.000Z",
          archived_at: null,
        },
        error: null,
      }),
    };
    const messageQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({
        data: [{
          id: "message-1",
          turn_id: "turn-1",
          role: "ASSISTANT",
          content: "mock answer",
          created_at: "2026-09-03T01:01:00.000Z",
          evidence_claims: [{ quote: "3회예요.", factIds: ["ROLLING_24H:URINE_COUNT"] }],
        }],
        error: null,
      }),
    };
    mocks.userClient.from
      .mockReturnValueOnce(threadQuery)
      .mockReturnValueOnce(messageQuery);

    const response = await GET(new Request(`https://bebestat.example/api/ai/threads/${threadId}`, {
      headers: { Authorization: "Bearer access-token" },
    }), context);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      thread: {
        threadId,
        title: "밤중 수유 질문",
        messages: [{
          content: "mock answer",
          evidence: [{ quote: "3회예요.", factIds: ["ROLLING_24H:URINE_COUNT"] }],
        }],
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("archives through the server-only RPC", async () => {
    mocks.adminClient.rpc.mockResolvedValue({ data: "2026-09-03T01:00:00.000Z", error: null });

    const response = await PATCH(request("PATCH", { archived: true }), context);

    expect(response.status).toBe(200);
    expect(mocks.adminClient.rpc).toHaveBeenCalledWith("bebestat_ai_set_thread_archived", {
      p_user_id: "user-1",
      p_thread_id: threadId,
      p_archived: true,
    });
  });

  it("renames through the server-only RPC", async () => {
    mocks.adminClient.rpc.mockResolvedValue({ data: "밤중 수유 질문", error: null });

    const response = await PATCH(request("PATCH", { title: "밤중 수유 질문" }), context);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ title: "밤중 수유 질문" });
    expect(mocks.adminClient.rpc).toHaveBeenCalledWith("bebestat_ai_set_thread_title", {
      p_user_id: "user-1",
      p_thread_id: threadId,
      p_title: "밤중 수유 질문",
    });
  });

  it("deletes through the server-only RPC", async () => {
    mocks.adminClient.rpc.mockResolvedValue({ data: true, error: null });

    const response = await DELETE(request("DELETE", {}), context);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, deleted: true });
    expect(mocks.adminClient.rpc).toHaveBeenCalledWith("bebestat_ai_delete_thread", {
      p_user_id: "user-1",
      p_thread_id: threadId,
    });
  });

  it("rejects extra mutation fields before authentication", async () => {
    const response = await PATCH(request("PATCH", { archived: true, userId: "other" }), context);

    expect(response.status).toBe(400);
    expect(mocks.adminClient.auth.getUser).not.toHaveBeenCalled();
  });

  it("rejects invalid titles before authentication", async () => {
    const tooLong = await PATCH(request("PATCH", { title: "a".repeat(41) }), context);
    const controlCharacter = await PATCH(request("PATCH", { title: "수유\t질문" }), context);

    expect(tooLong.status).toBe(400);
    expect(controlCharacter.status).toBe(400);
    expect(mocks.adminClient.auth.getUser).not.toHaveBeenCalled();
  });
});
