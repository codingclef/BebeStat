import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminClient: null as unknown as {
    rpc: ReturnType<typeof vi.fn>;
    from: ReturnType<typeof vi.fn>;
    auth: { admin: { createUser: ReturnType<typeof vi.fn>; listUsers: ReturnType<typeof vi.fn>; updateUserById: ReturnType<typeof vi.fn> } };
  },
  publicClient: null as unknown as { auth: { signInWithOtp: ReturnType<typeof vi.fn> } },
}));

vi.mock("@/lib/supabase-server", () => ({
  getServerConfig: () => ({
    supabaseUrl: "https://example.supabase.co",
    publishableKey: "public-key",
    serviceRoleKey: "service-key",
    inviteSecret: "invite-secret",
  }),
  createAdminClient: () => mocks.adminClient,
  createPublicClient: () => mocks.publicClient,
}));

import { POST } from "./route";

function inviteQuery(result: { data: { id: string } | null; error: { message: string } | null }) {
  const chain = {
    select: vi.fn(),
    eq: vi.fn(),
    is: vi.fn(),
    gt: vi.fn(),
    limit: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  chain.is.mockReturnValue(chain);
  chain.gt.mockReturnValue(chain);
  chain.limit.mockReturnValue(chain);
  return chain;
}

function request(email: string) {
  return new Request("http://localhost/api/auth/otp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

describe("OTP beta authorization", () => {
  beforeEach(() => {
    vi.stubEnv("BEBESTAT_BETA_ALLOWED_EMAILS", "owner@example.com");
    mocks.adminClient = {
      rpc: vi.fn(),
      from: vi.fn(),
      auth: {
        admin: {
          createUser: vi.fn(),
          listUsers: vi.fn(),
          updateUserById: vi.fn(),
        },
      },
    };
    mocks.publicClient = { auth: { signInWithOtp: vi.fn().mockResolvedValue({ error: null }) } };
  });

  afterEach(() => vi.unstubAllEnvs());

  it("uses the BebeStat owner list before the legacy list", async () => {
    vi.stubEnv("HARUWA_BETA_ALLOWED_EMAILS", "legacy-owner@example.com");
    mocks.adminClient.auth.admin.createUser.mockResolvedValue({ data: { user: { id: "new-owner" } }, error: null });

    const response = await POST(request("owner@example.com"));

    expect(response.status).toBe(200);
    expect(mocks.adminClient.rpc).not.toHaveBeenCalled();
    expect(mocks.adminClient.auth.admin.createUser).toHaveBeenCalledWith({
      email: "owner@example.com",
      email_confirm: true,
      app_metadata: { bebestat_onboarding: "OWNER" },
    });
  });

  it("sets the canonical onboarding claim when an owner already has an Auth account", async () => {
    vi.stubEnv("BEBESTAT_BETA_ALLOWED_EMAILS", "owner@example.com");
    const { createUser, listUsers, updateUserById } = mocks.adminClient.auth.admin;
    createUser.mockResolvedValue({ data: { user: null }, error: { code: "email_exists" } });
    listUsers.mockResolvedValue({
      data: { users: [{ id: "existing-owner", email: "owner@example.com", app_metadata: { provider: "email" } }] },
      error: null,
    });
    updateUserById.mockResolvedValue({ error: null });

    const response = await POST(request("owner@example.com"));

    expect(response.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith("existing-owner", {
      app_metadata: { provider: "email", bebestat_onboarding: "OWNER" },
    });
    expect(mocks.publicClient.auth.signInWithOtp).toHaveBeenCalledOnce();
  });

  it("lets an accepted parent request another OTP without an active invite", async () => {
    mocks.adminClient.rpc.mockResolvedValue({ data: [{ user_id: "parent-user", member_role: "parent" }], error: null });
    mocks.adminClient.auth.admin.createUser.mockResolvedValue({ data: { user: null }, error: { code: "email_exists" } });

    const response = await POST(request("accepted-parent@example.com"));

    expect(response.status).toBe(200);
    expect(mocks.adminClient.from).not.toHaveBeenCalled();
    expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
    expect(mocks.adminClient.auth.admin.listUsers).not.toHaveBeenCalled();
    expect(mocks.publicClient.auth.signInWithOtp).toHaveBeenCalledWith({
      email: "accepted-parent@example.com",
      options: { shouldCreateUser: false },
    });
  });

  it("still permits a first login backed by an active invitation", async () => {
    const query = inviteQuery({ data: { id: "invite-id" }, error: null });
    mocks.adminClient.rpc.mockResolvedValue({ data: [], error: null });
    mocks.adminClient.from.mockReturnValue(query);
    mocks.adminClient.auth.admin.createUser.mockResolvedValue({ data: { user: { id: "new-parent" } }, error: null });

    const response = await POST(request("invited-parent@example.com"));

    expect(response.status).toBe(200);
    expect(mocks.adminClient.from).toHaveBeenCalledWith("family_invites");
    expect(mocks.publicClient.auth.signInWithOtp).toHaveBeenCalledOnce();
  });

  it("rejects an unrelated email without creating or messaging an account", async () => {
    const query = inviteQuery({ data: null, error: null });
    mocks.adminClient.rpc.mockResolvedValue({ data: [], error: null });
    mocks.adminClient.from.mockReturnValue(query);

    const response = await POST(request("unrelated@example.com"));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ ok: false, code: "BETA_NOT_INVITED" });
    expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
    expect(mocks.publicClient.auth.signInWithOtp).not.toHaveBeenCalled();
  });
});
