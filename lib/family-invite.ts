import { createHmac, randomBytes } from "node:crypto";

const INVITE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const INVITE_CODE_LENGTH = 8;

export function normalizeInviteCode(value: unknown) {
  if (typeof value !== "string") return null;
  const normalized = value.toUpperCase().replace(/[\s-]/g, "");
  if (normalized.length !== INVITE_CODE_LENGTH || !/^[A-Z2-9]+$/.test(normalized)) return null;
  return normalized;
}

export function generateInviteCode(bytes = randomBytes(INVITE_CODE_LENGTH)) {
  return Array.from(bytes, (byte) => INVITE_CODE_ALPHABET[byte % INVITE_CODE_ALPHABET.length]).join("");
}

export function hashInviteValue(secret: string, namespace: "email" | "code", value: string) {
  return createHmac("sha256", secret).update(`${namespace}\0${value}`, "utf8").digest("hex");
}
