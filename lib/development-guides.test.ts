import { describe, expect, it } from "vitest";
import type { Baby } from "./domain";
import {
  DEVELOPMENT_CONTENT_VERSION,
  DEVELOPMENT_GUIDES,
  babyCalendarAgeDays,
  developmentGuideDismissalKey,
  developmentGuidesForStage,
  developmentSource,
  developmentStageForAge,
  homeDevelopmentGuide,
} from "./development-guides";

function baby(birthDate: string): Baby {
  return {
    id: "baby-1",
    scopeId: "family-1",
    displayName: "테스트 아이",
    birthDate,
    birthTime: null,
    birthTimezone: "Asia/Tokyo",
    version: 1,
    archivedAt: null,
    createdAt: "2026-08-29T00:00:00.000Z",
    updatedAt: "2026-08-29T00:00:00.000Z",
  };
}

describe("age-based development guides", () => {
  it.each([
    [0, "NEWBORN"],
    [27, "NEWBORN"],
    [28, "ONE_TO_THREE"],
    [90, "ONE_TO_THREE"],
    [91, "THREE_TO_SIX"],
    [181, "THREE_TO_SIX"],
    [182, "SIX_TO_NINE"],
    [273, "SIX_TO_NINE"],
    [274, "NINE_TO_TWELVE"],
    [365, "NINE_TO_TWELVE"],
  ])("maps day %i to %s", (ageDays, expected) => {
    expect(developmentStageForAge(ageDays)?.id).toBe(expected);
  });

  it("does not present the one-year content as a current-age recommendation after its range", () => {
    expect(developmentStageForAge(366)).toBeNull();
  });

  it("counts local calendar days without depending on the hour", () => {
    const child = baby("2026-08-28");
    expect(babyCalendarAgeDays(child, new Date(2026, 7, 29, 0, 1))).toBe(1);
    expect(babyCalendarAgeDays(child, new Date(2026, 7, 29, 23, 59))).toBe(1);
  });

  it("keeps four versioned and sourced guides per stage", () => {
    for (const stageId of ["NEWBORN", "ONE_TO_THREE", "THREE_TO_SIX", "SIX_TO_NINE", "NINE_TO_TWELVE"] as const) {
      const guides = developmentGuidesForStage(stageId);
      expect(guides).toHaveLength(4);
      for (const guide of guides) {
        expect(guide.contentVersion).toBe(DEVELOPMENT_CONTENT_VERSION);
        expect(guide.sourceIds.length).toBeGreaterThan(0);
        expect(guide.sourceIds.every((sourceId) => developmentSource(sourceId) !== null)).toBe(true);
        expect(guide.sourceCheckedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(guide.nextReviewAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it("rotates the home guide daily and skips device-dismissed content", () => {
    const child = baby("2026-08-22");
    const today = new Date(2026, 7, 29, 12);
    const tomorrow = new Date(2026, 7, 30, 12);
    const guide = homeDevelopmentGuide(child, today)!;

    expect(homeDevelopmentGuide(child, tomorrow)?.id).not.toBe(guide.id);
    expect(homeDevelopmentGuide(child, today, [developmentGuideDismissalKey(guide)])?.id).not.toBe(guide.id);
    expect(homeDevelopmentGuide(child, today, developmentGuidesForStage("NEWBORN").map(developmentGuideDismissalKey))).toBeNull();
  });

  it("keeps awake supervision, back-to-sleep, and clinician guidance on every tummy-time guide", () => {
    const tummyGuides = DEVELOPMENT_GUIDES.filter((guide) => guide.id.includes("tummy"));
    expect(tummyGuides).toHaveLength(2);
    for (const guide of tummyGuides) {
      const ko = guide.copy.ko.safetyNotes.join(" ");
      const ja = guide.copy.ja.safetyNotes.join(" ");
      expect(ko).toMatch(/깨어|보호자/);
      expect(ko).toMatch(/눕혀|수면/);
      expect(ko).toMatch(/의료진/);
      expect(ja).toMatch(/起き|見守/);
      expect(ja).toMatch(/あおむけ|睡眠/);
      expect(ja).toMatch(/担当医/);
    }
  });
});
