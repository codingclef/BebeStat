import type { AnalysisResult } from "./analytics";
import type { Locale } from "./domain";
import type { RecordingIncompleteRange } from "./recording-quality";

export type AnalysisViewModel = {
  comparisonReady: boolean;
  qualityClassName: string;
  qualityLabel: string;
  scopeLabel: string;
  baselineSampleLabel: string | null;
  comparisonEmptyLabel: string;
  incompleteActive: boolean;
  incompleteStateLabel: string;
  incompleteHelpLabel: string;
  incompleteActionLabel: string;
};

function incompleteRangeLabel(range: RecordingIncompleteRange, locale: Locale) {
  const formatter = new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${formatter.format(new Date(range.start))} – ${formatter.format(new Date(range.end))}`;
}

export function createAnalysisViewModel(
  result: AnalysisResult,
  locale: Locale,
  incompleteRange: RecordingIncompleteRange | null = null,
): AnalysisViewModel {
  const comparisonReady = result.baselineSampleCount >= 3;
  const incompleteActive = incompleteRange !== null;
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
    incompleteActive,
    incompleteStateLabel: incompleteActive
      ? locale === "ko" ? "기록 누락 기간 표시됨" : "記録漏れの期間を設定済み"
      : locale === "ko" ? "기록을 많이 빠뜨렸나요?" : "記録できなかった時間が多いですか？",
    incompleteHelpLabel: incompleteRange
      ? locale === "ko"
        ? `${incompleteRangeLabel(incompleteRange, locale)} 기록은 비교 기준에서 제외돼요. 기록 수치는 그대로 유지돼요.`
        : `${incompleteRangeLabel(incompleteRange, locale)}の記録を比較基準から除外しています。記録数は変わりません。`
      : locale === "ko"
        ? "누르면 직전 24시간을 비교 기준에서 제외해요. 수유·기저귀·수면 기록 수치는 바뀌지 않아요."
        : "押すと直前の24時間を比較基準から除外します。授乳・おむつ・睡眠の記録数は変わりません。",
    incompleteActionLabel: incompleteActive
      ? locale === "ko" ? "기록 누락 표시 취소" : "記録漏れの印を取り消す"
      : locale === "ko" ? "지난 24시간 기록 누락 표시하기" : "直前24時間の記録漏れを付ける",
  };
}
