import { describe, expect, it } from "vitest";
import type { AnalysisResult } from "./analytics";
import { createAnalysisViewModel } from "./analysis-view-model";

function result(baselineSampleCount: number, quality: AnalysisResult["quality"] = "USABLE"): AnalysisResult {
  return {
    metrics: {
      feedingCount: 0,
      breastCount: 0,
      bottleCount: 0,
      bottleMl: 0,
      unknownBottleCount: 0,
      breastfeedingSeconds: 0,
      feedingIntervalMedianMinutes: null,
      urineCount: 0,
      stoolCount: 0,
      sleepSeconds: 0,
      temperatureMin: null,
      temperatureMax: null,
      latestWeightG: null,
      latestWeightAt: null,
      observationCount: 0,
    },
    quality,
    qualityReasons: [],
    comparisons: [],
    baselineSampleCount,
  };
}

describe("analysis view model", () => {
  it("uses plain-language preparation copy and hides an empty sample count", () => {
    for (const locale of ["ko", "ja"] as const) {
      const model = createAnalysisViewModel(result(0), locale);
      expect(model.comparisonReady).toBe(false);
      expect(model.baselineSampleLabel).toBeNull();
      expect(model.qualityLabel).toBe(locale === "ko" ? "비교 준비 중" : "比較準備中");
      expect(JSON.stringify(model)).not.toContain("n=0");
    }
  });

  it("shows a localized plain-language sample label when comparison is ready", () => {
    expect(createAnalysisViewModel(result(3), "ko").baselineSampleLabel).toBe("24시간 구간 3개");
    expect(createAnalysisViewModel(result(4), "ja").baselineSampleLabel).toBe("24時間区間 4件");
  });

  it("keeps the rolling 24-hour scope explicit in both languages", () => {
    expect(createAnalysisViewModel(result(0), "ko").scopeLabel).toContain("현재 시각");
    expect(createAnalysisViewModel(result(0), "ja").scopeLabel).toContain("現在時刻");
  });
});
