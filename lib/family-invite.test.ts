import { describe, expect, it } from "vitest";
import { generateInviteCode, hashInviteValue, normalizeInviteCode } from "./family-invite";

describe("family invite helpers", () => {
  it("normalizes a human-entered eight-character code", () => {
    expect(normalizeInviteCode("abcd-2345")).toBe("ABCD2345");
    expect(normalizeInviteCode("short")).toBeNull();
    expect(normalizeInviteCode("ABCD10O1")).toBeNull();
  });

  it("generates codes without ambiguous characters", () => {
    const code = generateInviteCode(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(code).toHaveLength(8);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });

  it("uses namespaces so email and code hashes cannot collide", () => {
    const secret = "test-only-secret";
    expect(hashInviteValue(secret, "email", "same-value")).not.toBe(hashInviteValue(secret, "code", "same-value"));
    expect(hashInviteValue(secret, "email", "same-value")).toHaveLength(64);
  });
});
