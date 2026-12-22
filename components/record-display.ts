import type {
  CareEvent,
  DiaperDetail,
  FeedingDetail,
  FeedingSegment,
  HealthObservationItem,
  Locale,
  MeasurementDetail,
  ObservationCode,
  StoolColor,
  StoolConsistency,
} from "@/lib/domain";
import { formatBottleFeedingDuration } from "@/lib/bottle-duration";
import { formatFeedingInterval, type NextFeedingEstimate } from "@/lib/next-feeding";
import { completedSleepKind, sleepKindLabel } from "@/lib/sleep-kind";
import {
  formatClock,
  formatHoursMinutes,
  formatSleepDuration,
  localDateKey,
  sideTotals,
  timelineDateLabel,
  TOKYO_DAY_MS,
  tokyoDayStart,
} from "@/lib/time";
import { isExtraEventType } from "@/lib/extra-record";
import { extraRecordTitle, extraRecordValue } from "./ExtraRecordSheet";

export const appCopy = {
  ko: {
    savedLocal: "기기에 저장됨", urine: "소변", stool: "대변",
    quick: "빠른 기록", breastStart: "모유 수유 시작", breastContinue: "수유 계속", bottle: "젖병 수유", recent: "최근 기록",
    seeAll: "전체 보기", home: "홈", records: "타임라인", settings: "설정", feedingNow: "모유 수유 중", screenOn: "화면 켜짐",
    wakeUnavailable: "화면 켜두기 불가", wakePending: "화면 유지 요청 중", leftFeed: "왼쪽 수유", rightFeed: "오른쪽 수유", total: "전체", left: "왼쪽", right: "오른쪽",
    pause: "일시정지", resume: "계속하기", finish: "수유 끝내기", timerNote: "수유 중 반대쪽을 누르면 바로 전환되고, 일시정지 중 반대쪽을 누르면 그쪽으로 바로 다시 시작해요. 일시정지를 제외한 좌우 수유 시간이 합계 30분이 되면 자동으로 종료하고 기록해요.",
    timeline: "타임라인", all: "전체", feedingFilter: "수유", diaperFilter: "기저귀", sleepFilter: "수면", measurementFilter: "측정", observationFilter: "특이사항", today: "오늘", occurredAt: "발생 시각",
    startedAt: "시작 시각", endedAt: "종료 시각", inProgress: "진행 중", timeUnavailable: "시각 확인 필요",
    recordedBy: "기록한 사람", close: "닫기", preferences: "앱 설정", language: "표시 언어", theme: "화면 테마",
    system: "시스템", light: "밝게", dark: "어둡게", familyMode: "가족 베타", localMode: "로컬 모드", localOnly: "기록은 이 기기에 저장돼요.",
    releaseNotes: "업데이트 내역",
    undone: "실행 취소", togetherStool: "대변도 함께", togetherUrine: "소변도 함께", breastSideTitle: "어느 쪽부터 시작할까요?",
    breastSideHelp: "실제로 먼저 수유할 쪽을 선택하면 타이머가 시작돼요.", startLeft: "왼쪽부터", startRight: "오른쪽부터",
    bottleTitle: "젖병 수유", bottleHelp: "실제로 먹은 양을 기록해 주세요.", milkType: "먹인 내용", formula: "분유", expressedMilk: "유축 모유", quickAmount: "빠른 선택",
    amountLabel: "먹은 양", amountUnknown: "양을 기록하지 못했어요", bottleDuration: "먹는 데 걸린 시간 · 선택", minutes: "분", seconds: "초", saveBottle: "젖병 수유 기록하기", addBaby: "아이 추가",
    noRecords: "아직 기록이 없어요", noRecordsHelp: "홈의 빠른 기록으로 첫 기록을 남겨보세요.", edit: "기록 수정", analysis: "분석", record: "기록", more: "더보기",
  },
  ja: {
    savedLocal: "端末に保存済み", urine: "おしっこ", stool: "うんち",
    quick: "クイック記録", breastStart: "母乳", breastContinue: "授乳を続ける", bottle: "哺乳びん", recent: "最近の記録",
    seeAll: "すべて見る", home: "ホーム", records: "履歴", settings: "設定", feedingNow: "授乳中", screenOn: "画面オン",
    wakeUnavailable: "画面オン不可", wakePending: "画面維持を要求中", leftFeed: "左側の授乳", rightFeed: "右側の授乳", total: "合計", left: "左", right: "右",
    pause: "一時停止", resume: "再開", finish: "授乳を終了", timerNote: "授乳中に反対側を押すとすぐ切り替わり、一時停止中に反対側を押すとその側でそのまま再開します。一時停止を除いた左右の授乳時間が合計30分になると、自動で終了して記録します。",
    timeline: "タイムライン", all: "すべて", feedingFilter: "授乳", diaperFilter: "おむつ", sleepFilter: "睡眠", measurementFilter: "測定", observationFilter: "特記事項", today: "今日", occurredAt: "発生時刻",
    startedAt: "開始時刻", endedAt: "終了時刻", inProgress: "進行中", timeUnavailable: "時刻の確認が必要",
    recordedBy: "記録者", close: "閉じる", preferences: "アプリ設定", language: "表示言語", theme: "画面テーマ",
    system: "システム", light: "ライト", dark: "ダーク", familyMode: "家族ベータ", localMode: "ローカルモード", localOnly: "記録はこの端末に保存されます。",
    releaseNotes: "更新履歴",
    undone: "元に戻す", togetherStool: "うんちも追加", togetherUrine: "おしっこも追加", breastSideTitle: "どちらから始めますか？",
    breastSideHelp: "最初に授乳する側を選ぶと、タイマーが始まります。", startLeft: "左から", startRight: "右から",
    bottleTitle: "哺乳びんで授乳", bottleHelp: "実際に飲んだ量を記録します。", milkType: "飲ませた内容", formula: "ミルク", expressedMilk: "搾母乳", quickAmount: "クイック選択",
    amountLabel: "飲んだ量", amountUnknown: "量を記録できなかった", bottleDuration: "飲み終わるまでの時間・任意", minutes: "分", seconds: "秒", saveBottle: "哺乳びん授乳を記録", addBaby: "赤ちゃんを追加",
    noRecords: "まだ記録がありません", noRecordsHelp: "ホームのクイック記録から始めましょう。", edit: "記録を編集", analysis: "分析", record: "記録", more: "その他",
  },
} as const;

export const amountLabels = {
  SMALL: { ko: "적음", ja: "少量" }, MEDIUM: { ko: "보통", ja: "普通" }, LARGE: { ko: "많음", ja: "多量" },
} as const;

export const stoolColorLabels: Record<StoolColor, { ko: string; ja: string }> = {
  MECONIUM_BLACK: { ko: "검정·태변", ja: "黒・胎便" }, DARK_GREEN: { ko: "짙은 녹색", ja: "濃い緑" }, GREEN: { ko: "녹색", ja: "緑" },
  YELLOW: { ko: "노란색", ja: "黄色" }, BROWN: { ko: "갈색", ja: "茶色" }, RED: { ko: "붉은색", ja: "赤" },
  PALE_WHITE: { ko: "흰색·회백색", ja: "白・灰白色" }, OTHER: { ko: "기타", ja: "その他" }, UNKNOWN: { ko: "모름", ja: "不明" },
};

export const consistencyLabels: Record<StoolConsistency, { ko: string; ja: string }> = {
  WATERY: { ko: "물 같음", ja: "水様" }, LOOSE: { ko: "묽음", ja: "ゆるい" }, SOFT: { ko: "부드러움", ja: "軟らかい" },
  FORMED: { ko: "형태 있음", ja: "形あり" }, HARD: { ko: "단단함", ja: "硬い" }, UNKNOWN: { ko: "모름", ja: "不明" },
};

const observationShortLabels: Record<ObservationCode, { ko: string; ja: string }> = {
  ALERTNESS: { ko: "깨우기 어려움", ja: "起こしにくい" }, FEEDING_BEHAVIOR: { ko: "수유 행동 변화", ja: "授乳の様子の変化" },
  VOMITING: { ko: "구토", ja: "嘔吐" }, SKIN: { ko: "피부색 변화", ja: "皮膚の色の変化" }, BREATHING: { ko: "호흡 변화", ja: "呼吸の変化" },
  RASH: { ko: "발진", ja: "発疹" }, OTHER: { ko: "기타 특이사항", ja: "その他の特記事項" }, RECORDING_INCOMPLETE: { ko: "기록 누락 표시", ja: "記録漏れの印" },
};

export function eventMaps(
  feedingDetails: FeedingDetail[],
  feedingSegments: FeedingSegment[],
  diaperDetails: DiaperDetail[],
  measurementDetails: MeasurementDetail[] = [],
  healthObservationItems: HealthObservationItem[] = [],
) {
  const observations = new Map<string, HealthObservationItem>();
  for (const detail of healthObservationItems) {
    if (!observations.has(detail.eventId)) observations.set(detail.eventId, detail);
  }
  return {
    feeding: new Map(feedingDetails.map((detail) => [detail.eventId, detail])),
    diapers: new Map(diaperDetails.map((detail) => [detail.eventId, detail])),
    measurements: new Map(measurementDetails.map((detail) => [detail.eventId, detail])),
    observations,
    segments: feedingSegments.reduce((map, segment) => {
      const current = map.get(segment.eventId) ?? [];
      current.push(segment);
      map.set(segment.eventId, current);
      return map;
    }, new Map<string, FeedingSegment[]>()),
  };
}

export type EventMaps = ReturnType<typeof eventMaps>;

export function recordCopy(event: CareEvent, locale: Locale, maps: EventMaps, now = Date.now()) {
  if (isExtraEventType(event.eventType)) {
    const kind = event.eventType === "SOLID_FOOD" ? "solid-food" : event.eventType.toLowerCase();
    return { kind, extraKind: event.eventType, title: extraRecordTitle(event.eventType, locale), detail: extraRecordValue(event.extra) };
  }
  if (event.eventType === "SLEEP") {
    const seconds = Math.max(0, ((event.endedAt ? Date.parse(event.endedAt) : now) - Date.parse(event.occurredAt)) / 1000);
    const duration = formatSleepDuration(seconds, locale);
    const kind = completedSleepKind(event);
    return { kind: "sleep" as const, title: kind ? sleepKindLabel(kind, locale) : appCopy[locale].sleepFilter, detail: event.endedAt ? duration : (locale === "ko" ? `${duration} · 수면 중` : `${duration}・睡眠中`) };
  }
  if (event.eventType === "MEASUREMENT") {
    const detail = maps.measurements.get(event.id);
    return { kind: "measurement" as const, title: detail?.kind === "WEIGHT" ? (locale === "ko" ? "체중" : "体重") : (locale === "ko" ? "체온" : "体温"), detail: detail ? `${detail.value}${detail.unit === "G" ? "g" : "°C"}` : "—" };
  }
  if (event.eventType === "OBSERVATION") {
    const detail = maps.observations.get(event.id);
    if (detail?.code === "RECORDING_INCOMPLETE") {
      return { kind: "observation" as const, recordingIncomplete: true, title: locale === "ko" ? "기록 누락" : "記録漏れ", detail: locale === "ko" ? "비교 제외 기간" : "比較から除外する期間" };
    }
    return { kind: "observation" as const, title: locale === "ko" ? "특이사항" : "特記事項", detail: detail ? observationShortLabels[detail.code][locale] : "—" };
  }
  if (event.eventType === "DIAPER") {
    const detail = maps.diapers.get(event.id);
    const parts = [detail?.hasUrine ? appCopy[locale].urine : null, detail?.hasStool ? appCopy[locale].stool : null].filter(Boolean);
    const diaperTone = detail?.hasStool ? "stool" : detail?.hasUrine ? "urine" : undefined;
    return { kind: "diaper" as const, title: locale === "ko" ? "기저귀" : "おむつ", detail: parts.join(" + "), diaperTone };
  }
  const feeding = maps.feeding.get(event.id);
  if (feeding?.method === "BOTTLE") {
    const amount = feeding.amountKnown ? `${feeding.consumedMl ?? 0}ml ${locale === "ko" ? "섭취" : "飲んだ"}` : (locale === "ko" ? "양 모름" : "量不明");
    const duration = formatBottleFeedingDuration(feeding.durationSeconds, locale);
    const detail = duration ? `${amount}${locale === "ko" ? " · " : "・"}${duration}` : amount;
    const expressed = feeding.milkType === "EXPRESSED_BREAST_MILK";
    return { kind: "bottle" as const, title: expressed ? (locale === "ko" ? "유축 모유" : "搾母乳") : (locale === "ko" ? "분유" : "ミルク"), detail };
  }
  const totals = sideTotals(maps.segments.get(event.id) ?? [], now);
  const detail = locale === "ko"
    ? `왼쪽 ${Math.floor(totals.LEFT / 60)}분 · 오른쪽 ${Math.floor(totals.RIGHT / 60)}분`
    : `左 ${Math.floor(totals.LEFT / 60)}分 · 右 ${Math.floor(totals.RIGHT / 60)}分`;
  return { kind: "breast" as const, title: locale === "ko" ? "모유" : "母乳", detail };
}

export function groupTimelineEvents(events: CareEvent[], now: number, locale: Locale) {
  const groups = new Map<string, CareEvent[]>();
  const sorted = [...events].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
  for (const event of sorted) {
    const key = localDateKey(event.occurredAt);
    const group = groups.get(key);
    if (group) group.push(event);
    else groups.set(key, [event]);
  }
  return Array.from(groups, ([key, groupedEvents]) => ({
    key,
    label: timelineDateLabel(groupedEvents[0].occurredAt, now, locale),
    events: groupedEvents,
  }));
}

export function timelineCutoffForDays(now: number, days: number) {
  return tokyoDayStart(now) - Math.max(0, days - 1) * TOKYO_DAY_MS;
}

export function syncTimeLabel(value: string | null | undefined, locale: Locale) {
  if (!value) return locale === "ko" ? "아직 없음" : "まだありません";
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function backupTimeLabel(value: string, locale: Locale) {
  const formatted = new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
  return locale === "ko" ? `마지막 파일 저장 요청: ${formatted}` : `最終ファイル保存: ${formatted}`;
}

export function nextFeedingBasis(estimate: NextFeedingEstimate, locale: Locale) {
  const interval = formatFeedingInterval(estimate.intervalMinutes, locale);
  const source = estimate.source === "FORMULA"
    ? (locale === "ko" ? "마지막 분유 수유 후" : "最後のミルクから")
    : (locale === "ko" ? "마지막 모유 수유 후" : "最後の母乳授乳から");
  return locale === "ko" ? `${source} ${interval}` : `${source}${interval}`;
}

export function homeSummaryTime(iso: string, now: number, locale: Locale) {
  const clock = formatClock(iso, locale);
  const day = localDateKey(iso);
  if (day === localDateKey(now)) return clock;
  const date = day === localDateKey(now + TOKYO_DAY_MS)
    ? (locale === "ko" ? "내일" : "明日")
    : timelineDateLabel(iso, now, locale);
  return `${date} ${clock}`;
}

export function wakeElapsedLabel(elapsedMs: number, locale: Locale) {
  if (elapsedMs < 60_000) return locale === "ko" ? "방금 깼어요" : "起きたばかり";
  const duration = formatHoursMinutes(elapsedMs / 1000, locale);
  return locale === "ko" ? `깬 지 ${duration}` : `起きてから${duration}`;
}
