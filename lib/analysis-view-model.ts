import type { AnalysisResult } from "./analytics";
import type { Locale } from "./domain";

export type AnalysisViewModel = {
  comparisonReady: boolean;
  qualityClassName: string;
  qualityLabel: string;
  scopeLabel: string;
  baselineSampleLabel: string | null;
  comparisonEmptyLabel: string;
  incompleteActionLabel: (active: boolean) => string;
};

export function createAnalysisViewModel(result: AnalysisResult, locale: Locale): AnalysisViewModel {
  const comparisonReady = result.baselineSampleCount >= 3;
  const qualityLabel = !comparisonReady
    ? locale === "ko" ? "비교 준비 중" : "比較準備中"
    : result.quality === "USABLE"
      ? locale === "ko" ? "비교 가능" : "比較可能"
      : result.quality === "DEGRADED"
        ? locale === "ko" ? "주의해서 보기" : "注意して確認"
        : locale === "ko" ? "데이터 부족" : "データ不足";

  return {
    comparisonReady,
    qualityClassName: comparisonReady ? `quality-${result.quality.toLowerCase()}` : "quality-preparing",
    qualityLabel,
    scopeLabel: locale === "ko"
      ? "현재 시각부터 거슬러 올라간 최근 24시간의 기록"
      : "現在時刻から遡った直近24時間の記録",
    baselineSampleLabel: comparisonReady
      ? locale === "ko"
        ? `24시간 구간 ${result.baselineSampleCount}개`
        : `24時間区間 ${result.baselineSampleCount}件`
      : null,
    comparisonEmptyLabel: locale === "ko"
      ? "이전의 겹치지 않는 24시간 구간이 3개 이상 모이면 비교를 시작해요."
      : "過去の重ならない24時間区間が3件以上集まると比較を始めます。",
    incompleteActionLabel: (active) => active
      ? locale === "ko" ? "최근 24시간 누락 표시 취소" : "直近24時間の記録漏れを取消"
      : locale === "ko" ? "최근 24시간 기록이 불완전해요" : "直近24時間の記録が不完全です",
  };
}
