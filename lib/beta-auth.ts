const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0 || normalized.length > 254 || !SIMPLE_EMAIL_PATTERN.test(normalized)) return null;
  return normalized;
}

export function parseAllowedEmails(value: string | undefined) {
  return new Set(
    (value ?? "")
      .split(",")
      .map((email) => normalizeEmail(email))
      .filter((email): email is string => email !== null),
  );
}

export function isExistingUserError(code: string | undefined) {
  return code === "email_exists" || code === "user_already_exists";
}

export function isOtpRateLimitError(code: string | undefined) {
  return code === "over_email_send_rate_limit" || code === "over_request_rate_limit";
}
