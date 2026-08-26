import { describe, expect, it } from "vitest";
import { isExistingUserError, isOtpRateLimitError, normalizeEmail, parseAllowedEmails } from "./beta-auth";

describe("beta auth helpers", () => {
  it("normalizes valid emails and rejects malformed input", () => {
    expect(normalizeEmail(" Parent@Example.COM ")).toBe("parent@example.com");
    expect(normalizeEmail("not-an-email")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });

  it("parses a case-insensitive comma-separated allowlist", () => {
    expect([...parseAllowedEmails("One@Example.com, two@example.com, invalid")]).toEqual([
      "one@example.com",
      "two@example.com",
    ]);
  });

  it("recognizes idempotent user creation and rate-limit errors", () => {
    expect(isExistingUserError("email_exists")).toBe(true);
    expect(isExistingUserError("unexpected_failure")).toBe(false);
    expect(isOtpRateLimitError("over_email_send_rate_limit")).toBe(true);
    expect(isOtpRateLimitError("unexpected_failure")).toBe(false);
  });
});
