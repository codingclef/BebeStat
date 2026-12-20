import { afterEach, expect, it, vi } from "vitest";
import { purgeRetiredChildPhotos } from "./child-photo-server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("sends exact removal evidence separately from verified object absence", async () => {
  const bucket = "bebestat-child-photos";
  const family_id = "11111111-1111-4111-8111-111111111111";
  const baby_id = "22222222-2222-4222-8222-222222222222";
  const rows = [1, 2, 3, 4].map(index => ({
    family_id,
    baby_id,
    revision: `33333333-3333-4333-8333-33333333333${index}`,
  }));
  const objectPath = ({ revision }: (typeof rows)[number]) => `${family_id}/${baby_id}/${revision}.jpg`;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://storage.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-fixture");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-fixture");
  const bucketConfig = {
    id: bucket, public: false, file_size_limit: 98_304, allowed_mime_types: ["image/jpeg"],
    versioning_status: "DISABLED", created_at: "2026-01-01", updated_at: "2026-01-01",
  };
  const ack = vi.fn();
  const fetchFixture = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/bebestat_child_photo_claim_cleanup")) return Response.json(rows);
    if (path.endsWith("/bebestat_child_photo_finish_cleanup")) {
      const payload = JSON.parse(String(init?.body));
      ack(payload);
      return Response.json(2);
    }
    if (path.endsWith(`/bucket/${bucket}`)) return Response.json(bucketConfig);
    if (init?.method === "DELETE") return Response.json([{ name: objectPath(rows[3]) }]);
    if (path.endsWith(objectPath(rows[1]))) {
      return Response.json({ statusCode: "404", code: "NoSuchBucket", message: "Missing fixture bucket" }, { status: 400 });
    }
    if (rows.some(row => path.endsWith(objectPath(row)))) {
      return Response.json({ statusCode: "404", code: "NoSuchKey", message: "Missing fixture object" }, { status: 400 });
    }
    throw new Error("Unexpected fixture path");
  });
  vi.stubGlobal("fetch", fetchFixture);

  await expect(purgeRetiredChildPhotos()).resolves.toBe(2);
  expect(ack).toHaveBeenCalledExactlyOnceWith({
    p_claim: expect.any(String),
    p_observed: [rows[3].revision],
    p_absent: [rows[0].revision, rows[2].revision, rows[3].revision],
  });
});
