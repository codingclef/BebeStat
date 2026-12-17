import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configured: true,
  adminClient: null as unknown as {
    rpc: ReturnType<typeof vi.fn>;
    from: ReturnType<typeof vi.fn>;
    auth: { admin: { createUser: ReturnType<typeof vi.fn>; listUsers: ReturnType<typeof vi.fn>; updateUserById: ReturnType<typeof vi.fn> } };
  },
  publicClient: null as unknown as { auth: { signInWithOtp: ReturnType<typeof vi.fn> } },
}));

vi.mock("@/lib/supabase-server", () => ({
  getServerConfig: () => mocks.configured ? ({
    supabaseUrl: "https://example.supabase.co",
    publishableKey: "public-key",
    serviceRoleKey: "service-key",
    inviteSecret: "invite-secret",
  }) : null,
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

function streamedRequest(parts: Uint8Array[], headers?: HeadersInit, cancel?: () => void | Promise<void>) {
  const chunks = [...parts];
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const part = chunks.shift();
      if (part) controller.enqueue(part);
      else controller.close();
    },
    cancel,
  }, { highWaterMark: 0 });
  const options: RequestInit & { duplex: "half" } = { method: "POST", body, headers, duplex: "half" };
  return new Request("http://localhost/api/auth/otp", options);
}

const encoder = new TextEncoder();

function bodyAtByteSize(size: number) {
  const json = JSON.stringify({ email: "owner@example.com", note: "" });
  return encoder.encode(json.replace('""', `"${"x".repeat(size - encoder.encode(json).length)}"`));
}

describe("OTP beta authorization", () => {
  beforeEach(() => {
    mocks.configured = true;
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

  it("marks a new allowed owner with BebeStat onboarding metadata", async () => {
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
  it("accepts exactly 1,024 bytes across chunks without content-type or content-length", async () => {
    const bytes = bodyAtByteSize(1024);
    expect(bytes.byteLength).toBe(1024);
    mocks.adminClient.auth.admin.createUser.mockResolvedValue({ data: { user: { id: "new-owner" } }, error: null });
    const response = await POST(streamedRequest([bytes.subarray(0, 511), bytes.subarray(511)]));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.publicClient.auth.signInWithOtp).toHaveBeenCalledOnce();
  });

  it("reads valid short JSON when declared length is non-numeric or smaller", async () => {
    mocks.adminClient.auth.admin.createUser.mockResolvedValue({ data: { user: { id: "new-owner" } }, error: null });
    const bytes = encoder.encode(JSON.stringify({ email: "owner@example.com" }));
    expect((await POST(streamedRequest([bytes], { "content-length": "unknown" }))).status).toBe(200);
    expect((await POST(streamedRequest([bytes], { "content-length": "1" }))).status).toBe(200);
  });

  it.each([undefined, { "content-length": "16" }])(
    "rejects 1,025 actual bytes regardless of absent/short declared length (%j)",
    async (headers) => {
      const bytes = bodyAtByteSize(1025);
      const cancel = vi.fn(() => new Promise<void>(() => {}));
      const response = await POST(streamedRequest([bytes.subarray(0, 1024), bytes.subarray(1024)], headers, cancel));

      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: false, code: "INVALID_EMAIL" });
      expect(cancel).toHaveBeenCalledOnce();
      expect(mocks.adminClient.rpc).not.toHaveBeenCalled();
      expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
      expect(mocks.publicClient.auth.signInWithOtp).not.toHaveBeenCalled();
    },
  );

  it("counts UTF-8 bytes, not characters", async () => {
    const json = JSON.stringify({ email: "owner@example.com", note: "가".repeat(400) });
    const bytes = encoder.encode(json);
    const split = encoder.encode(json.slice(0, json.indexOf("가"))).length + 1;
    expect(json.length).toBeLessThan(1024);
    expect(bytes.byteLength).toBeGreaterThan(1024);
    const response = await POST(streamedRequest([bytes.subarray(0, split), bytes.subarray(split)]));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, code: "INVALID_EMAIL" });
    expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
    expect(mocks.publicClient.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("cancels the body and preserves the invalid response for an oversized declared length", async () => {
    const cancel = vi.fn();
    const response = await POST(streamedRequest([encoder.encode("{}")], { "content-length": "1025" }, cancel));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, code: "INVALID_EMAIL" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(mocks.adminClient.rpc).not.toHaveBeenCalled();
    expect(mocks.publicClient.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("decodes valid UTF-8 split between chunks without requiring a JSON content-type", async () => {
    mocks.adminClient.auth.admin.createUser.mockResolvedValue({ data: { user: { id: "new-owner" } }, error: null });
    const json = JSON.stringify({ email: "owner@example.com", note: "가" });
    const bytes = encoder.encode(json);
    const split = json.indexOf("가") + 1;
    expect((await POST(streamedRequest([bytes.subarray(0, split), bytes.subarray(split)]))).status).toBe(200);
    expect(mocks.publicClient.auth.signInWithOtp).toHaveBeenCalledOnce();
  });

  it.each([
    [429, "OTP_RATE_LIMIT", "over_email_send_rate_limit"],
    [502, "OTP_SEND_FAILED", "unavailable"],
  ])("keeps provider response %d and %s for an authorized account", async (status, code, providerCode) => {
    mocks.adminClient.rpc.mockResolvedValue({ data: [{ user_id: "parent-user" }], error: null });
    mocks.publicClient.auth.signInWithOtp.mockResolvedValue({ error: { code: providerCode } });
    const response = await POST(request("accepted-parent@example.com"));

    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false, code });
  });

  it("keeps the no-store 503 response when server auth is not configured", async () => {
    mocks.configured = false;
    const response = await POST(request("owner@example.com"));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false, code: "AUTH_NOT_READY" });
    expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
  });

  it("rejects an already consumed body before account handling", async () => {
    const consumed = request("owner@example.com");
    await consumed.text();
    expect(consumed.bodyUsed).toBe(true);
    const response = await POST(consumed);

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false, code: "INVALID_EMAIL" });
    expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
    expect(mocks.publicClient.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("rejects a locked body without reading it or releasing another consumer's reader", async () => {
    const locked = request("owner@example.com");
    const reader = locked.body!.getReader();
    try {
      expect(locked.bodyUsed).toBe(false);
      const response = await POST(locked);
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: false, code: "INVALID_EMAIL" });
      expect(locked.body!.locked).toBe(true);
      expect(locked.bodyUsed).toBe(false);
      expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
      expect(mocks.publicClient.auth.signInWithOtp).not.toHaveBeenCalled();
    } finally {
      reader.releaseLock();
    }
  });

  it("keeps malformed or interrupted JSON independent of account handling", async () => {
    const malformed = await POST(streamedRequest([encoder.encode('{"email":')]));
    const body = new ReadableStream({ pull(controller) { controller.error(new Error("Synthetic interrupted stream")); } });
    const options: RequestInit & { duplex: "half" } = { method: "POST", body, duplex: "half" };
    const interrupted = await POST(new Request("http://localhost/api/auth/otp", options));
    for (const response of [malformed, interrupted]) {
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: false, code: "INVALID_EMAIL" });
    }
    expect(mocks.adminClient.auth.admin.createUser).not.toHaveBeenCalled();
    expect(mocks.publicClient.auth.signInWithOtp).not.toHaveBeenCalled();
  });

});
