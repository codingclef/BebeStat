import { afterEach, describe, expect, it, vi } from "vitest";
import { getServerConfig } from "./supabase-server";

describe("getServerConfig", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("keeps core auth and AI available without the invite-only secret", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.stubEnv("BEBESTAT_INVITE_SECRET", "");
    vi.stubEnv("HARUWA_INVITE_SECRET", "legacy-fixture");

    expect(getServerConfig()).toMatchObject({
      supabaseUrl: "https://example.supabase.co",
      publishableKey: "public-key",
      serviceRoleKey: "service-key",
      inviteSecret: "",
    });
  });
});
