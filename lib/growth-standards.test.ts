import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  createGrowthScale,
  downsampleGrowthRecords,
  getHeightRecords,
  getInvalidHeightRecords,
} from "./analysis-visualization";
import { CareRepository } from "./care-repository";
import {
  ageMonthsAtTimestamp,
  WHO_MAX_MONTHS,
  whoReferenceAtMonth,
  whoReferenceCurve,
} from "./growth-standards";
import { BebeStatDatabase } from "./local-db";

describe("WHO 0–24m growth standards", () => {
  it("keeps P3 < P50 < P97 and strictly increasing values across 0..24 months", () => {
    for (const metric of ["WEIGHT", "HEIGHT"] as const) {
      for (const sex of ["MALE", "FEMALE", null] as const) {
        let prevP3 = 0;
        let prevP50 = 0;
        let prevP97 = 0;
        for (let month = 0; month <= WHO_MAX_MONTHS; month += 1) {
          const band = whoReferenceAtMonth(metric, sex, month);
          expect(band).not.toBeNull();
          expect(band!.p3).toBeLessThan(band!.p50);
          expect(band!.p50).toBeLessThan(band!.p97);
          expect(band!.p3).toBeGreaterThan(prevP3);
          expect(band!.p50).toBeGreaterThan(prevP50);
          expect(band!.p97).toBeGreaterThan(prevP97);
          prevP3 = band!.p3;
          prevP50 = band!.p50;
          prevP97 = band!.p97;
        }
      }
    }
  });

  it("uses the combined boy/girl envelope when sex is null", () => {
    for (const metric of ["WEIGHT", "HEIGHT"] as const) {
      const boy = whoReferenceAtMonth(metric, "MALE", 6)!;
      const girl = whoReferenceAtMonth(metric, "FEMALE", 6)!;
      const combined = whoReferenceAtMonth(metric, null, 6)!;
      expect(combined.p3).toBe(Math.min(boy.p3, girl.p3));
      expect(combined.p50).toBe(Math.round((boy.p50 + girl.p50) / 2));
      expect(combined.p97).toBe(Math.max(boy.p97, girl.p97));
    }
  });

  it("interpolates fractional months and returns null outside 0..24 months", () => {
    const m2 = whoReferenceAtMonth("WEIGHT", "MALE", 2)!;
    const m3 = whoReferenceAtMonth("WEIGHT", "MALE", 3)!;
    const m25 = whoReferenceAtMonth("WEIGHT", "MALE", 2.5)!;
    expect(m25.p50).toBe(Math.round((m2.p50 + m3.p50) / 2));
    expect(whoReferenceAtMonth("WEIGHT", "MALE", -0.1)).toBeNull();
    expect(whoReferenceAtMonth("HEIGHT", "FEMALE", 24.1)).toBeNull();
  });

  it("computes age in months from birthDate and generates clipped WHO curves", () => {
    const age = ageMonthsAtTimestamp(
      { birthDate: "2026-08-21", birthTime: null },
      Date.parse("2026-11-21T00:00:00+09:00"),
    );
    expect(age).toBeGreaterThan(2.9);
    expect(age).toBeLessThan(3.1);
    const curve = whoReferenceCurve("HEIGHT", "MALE", 0, 4);
    expect(curve.map((point) => point.ageMonths)).toEqual([0, 1, 2, 3, 4]);
    expect(whoReferenceCurve("WEIGHT", null, 25, 30)).toEqual([]);
  });
});

describe("growth scale and downsampling", () => {
  it("always enforces at most 8 Y-axis ticks across narrow and full 0–24m spans", () => {
    const narrowWeight = createGrowthScale([5000, 5050], [], 500, 8)!;
    expect(narrowWeight.ticks.length).toBeLessThanOrEqual(8);
    expect(narrowWeight.max - narrowWeight.min).toBeGreaterThanOrEqual(500);

    const fullWeight = createGrowthScale([3300, 12100], [2500, 15060], 500, 8)!;
    expect(fullWeight.ticks.length).toBeLessThanOrEqual(8);
    expect(fullWeight.min).toBeLessThanOrEqual(2500);
    expect(fullWeight.max).toBeGreaterThanOrEqual(15060);

    const fullHeight = createGrowthScale([499, 878], [456, 936], 40, 8)!;
    expect(fullHeight.ticks.length).toBeLessThanOrEqual(8);
    expect(fullHeight.min).toBeLessThanOrEqual(456);
    expect(fullHeight.max).toBeGreaterThanOrEqual(936);
  });

  it("downsamples large series while preserving endpoints", () => {
    const records = Array.from({ length: 150 }, (_, index) => ({ timestamp: index * 1000 }));
    const sampled = downsampleGrowthRecords(records, 80);
    expect(sampled.length).toBeLessThanOrEqual(80);
    expect(sampled[0]).toBe(records[0]);
    expect(sampled.at(-1)).toBe(records.at(-1));
  });
});

describe("repository baby sex and historical height-only growth records", () => {
  it("persists optional baby sex on create/update and keeps height-only growth records older than 120 days in snapshot", async () => {
    const db = new BebeStatDatabase(`bebestat-growth-test-${Date.now()}-${Math.random()}`);
    const repository = new CareRepository(db, "local-family");
    await repository.initialize();

    const baby = await repository.createBaby({
      displayName: "태하",
      birthDate: "2026-01-10",
      birthTime: null,
      sex: "MALE",
    });
    expect(baby.sex).toBe("MALE");

    const updated = await repository.updateBaby({
      babyId: baby.id,
      displayName: "태하",
      birthDate: "2026-01-10",
      birthTime: null,
      sex: "FEMALE",
    });
    expect(updated.sex).toBe("FEMALE");

    const cleared = await repository.updateBaby({
      babyId: baby.id,
      displayName: "태하",
      birthDate: "2026-01-10",
      birthTime: null,
      sex: null,
    });
    expect(cleared.sex).toBeNull();

    const oldIso = new Date(Date.now() - 180 * 86_400_000).toISOString();
    await repository.recordExtra(baby.id, oldIso, { kind: "GROWTH", heightMm: 525, weightG: null });

    const snapshot = await repository.snapshot();
    const heights = getHeightRecords(snapshot, baby.id, Date.now());
    expect(heights).toHaveLength(1);
    expect(heights[0].valueMm).toBe(525);
    expect(getInvalidHeightRecords(snapshot, baby.id, Date.now())).toHaveLength(0);

    await db.delete();
  });
});
