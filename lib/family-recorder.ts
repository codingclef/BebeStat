import type { FamilyRecorder, FamilyRole, Locale } from "./domain";

const roleLabels: Record<FamilyRole, Record<Locale, string>> = {
  owner: { ko: "아빠", ja: "パパ" },
  parent: { ko: "엄마", ja: "ママ" },
};

export function familyRecorderLabel(
  createdBy: string | null | undefined,
  recorders: FamilyRecorder[],
  locale: Locale,
  localOnly = false,
) {
  if (localOnly) return locale === "ko" ? "이 기기" : "この端末";
  const recorder = createdBy ? recorders.find((member) => member.userId === createdBy) : null;
  if (recorder) return roleLabels[recorder.role][locale];
  return locale === "ko" ? "동기화 후 확인" : "同期後に確認";
}
