"use client";

import Image from "next/image";
import appIcon from "@/public/bebestat-icon-192.png";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Baby, CareEvent, DiaperAmount, DiaperDetail, ExtraRecord, FamilyRecorder, FamilyRole, FeedingDetail, FeedingSegment, HealthObservationItem, Locale, MeasurementDetail, MilkType, ObservationCode, StoolColor, StoolConsistency } from "@/lib/domain";
import { LOCAL_SCOPE_ID } from "@/lib/domain";
import { ChildPhotoSheet } from "@/components/ChildPhotoSheet";
import { ChildPhotoViewerModal } from "@/components/ChildPhotoViewerModal";
import { useChildPhoto } from "@/lib/use-child-photo";
import { documentLanguage, readDevicePreferences, resolveTheme, saveLocale, saveThemePreference, type Theme, type ThemePreference } from "@/lib/device-preferences";
import { synchronizeRestoredBacklog, useRemoteSync } from "@/lib/remote-sync";
import { LAST_BACKUP_AT_STORAGE_KEY, type RestoreLocalBackupResult } from "@/lib/local-backup";
import { rangesOverlap, recordingIncompleteEventRange, recordingIncompleteRanges, RECORDING_INCOMPLETE_WINDOW_MS } from "@/lib/recording-quality";
import type { AnalysisRange } from "@/lib/analysis-visualization";
import { getCareValidationIssues } from "@/lib/care-validation";
import { releaseNotes } from "@/lib/release-notes";
import { feedingIntervalsForBaby, formatFeedingInterval, nextFeedingEstimate, type NextFeedingEstimate } from "@/lib/next-feeding";
import { familyRecorderLabel } from "@/lib/family-recorder";
import { bottleDurationFromParts, bottleDurationParts, formatBottleFeedingDuration, MAX_BOTTLE_FEEDING_DURATION_SECONDS } from "@/lib/bottle-duration";
import { useCareData } from "@/lib/use-care-data";
import { completedSleepKind, sleepKindLabel, timelineNapNumbers } from "@/lib/sleep-kind";
import { completedSleepEndTimes } from "@/lib/last-wake";
import { useTimelineData } from "@/lib/use-timeline-data";
import { useWakeLock } from "@/lib/use-wake-lock";
import { babyAgeLabel, breastFeedingLimitReachedAt, formatClock, formatDuration, formatHoursMinutes, formatSleepDuration, fromDateTimeLocal, localDateKey, segmentSeconds, sideTotals, timelineDateLabel, tokyoDayStart, TOKYO_DAY_MS, toDateTimeLocal } from "@/lib/time";
import {
  AnalysisIcon,
  ArrowLeftIcon,
  BottleIcon,
  CheckIcon,
  ChevronIcon,
  ClockIcon,
  DiaperIcon,
  DropIcon,
  HomeIcon,
  MoonIcon,
  PlusIcon,
  RecordIcon,
  SettingsIcon,
  SunIcon,
  SystemThemeIcon,
  TimelineIcon,
} from "./Icons";
import { BackupRestorePanel } from "./BackupRestorePanel";
import { DateTimeLocalField } from "./DateTimeLocalField";
import { DataIssuesView } from "./DataIssuesView";
import { DevelopmentGuidesView } from "./DevelopmentGuidesView";
import { OutfitCard } from "./OutfitCard";
import { OutfitFeedbackSettings, OutfitProposalSheet, type OutfitProposal } from "./OutfitFeedback";
import { RevisionHistoryPanel } from "./RevisionHistoryPanel";
import { AnalysisView, OtherRecordSheet, V02EditSheet } from "./V02Views";
import { useEntrySheetBehavior } from "./useEntrySheetBehavior";
import { ExtraRecordIcon, ExtraRecordSheet, extraRecordTitle, extraRecordValue } from "./ExtraRecordSheet";
import { isExtraEventType } from "@/lib/extra-record";
import { FeedingIntervalSettings } from "./FeedingIntervalSettings";
import { FeedingNotificationSetting } from "./FeedingNotificationSetting";

type View = "home" | "timer" | "timeline" | "analysis" | "development" | "issues" | "settings";
type EntrySheet = "breast" | "bottle" | "baby" | "other" | "release-notes" | ExtraRecord["kind"] | null;
type Filter = "all" | "feeding" | "diaper" | "sleep" | "measurement" | "observation";
type Snackbar = { message: string; action?: string; onAction?: () => void; dismissOnNavigate?: boolean };
type BreastSegmentDraft = { id: string; side: "LEFT" | "RIGHT"; minutes: string; seconds: string };
type FamilyInvite = { code: string; expiresAt: string; invitedEmail: string };

const TIMER_HOME_STORAGE_KEY = "bebestat-timer-home-v1";
const filterEventTypes: Record<Exclude<Filter, "all">, CareEvent["eventType"]> = {
  feeding: "FEEDING",
  diaper: "DIAPER",
  sleep: "SLEEP",
  measurement: "MEASUREMENT",
  observation: "OBSERVATION",
};

const copy = {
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

const amountLabels = {
  SMALL: { ko: "적음", ja: "少量" }, MEDIUM: { ko: "보통", ja: "普通" }, LARGE: { ko: "많음", ja: "多量" },
} as const;

const stoolColorLabels: Record<StoolColor, { ko: string; ja: string }> = {
  MECONIUM_BLACK: { ko: "검정·태변", ja: "黒・胎便" }, DARK_GREEN: { ko: "짙은 녹색", ja: "濃い緑" }, GREEN: { ko: "녹색", ja: "緑" },
  YELLOW: { ko: "노란색", ja: "黄色" }, BROWN: { ko: "갈색", ja: "茶色" }, RED: { ko: "붉은색", ja: "赤" },
  PALE_WHITE: { ko: "흰색·회백색", ja: "白・灰白色" }, OTHER: { ko: "기타", ja: "その他" }, UNKNOWN: { ko: "모름", ja: "不明" },
};

const consistencyLabels: Record<StoolConsistency, { ko: string; ja: string }> = {
  WATERY: { ko: "물 같음", ja: "水様" }, LOOSE: { ko: "묽음", ja: "ゆるい" }, SOFT: { ko: "부드러움", ja: "軟らかい" },
  FORMED: { ko: "형태 있음", ja: "形あり" }, HARD: { ko: "단단함", ja: "硬い" }, UNKNOWN: { ko: "모름", ja: "不明" },
};

function eventMaps(
  feedingDetails: FeedingDetail[],
  feedingSegments: FeedingSegment[],
  diaperDetails: DiaperDetail[],
  measurementDetails: MeasurementDetail[] = [],
  healthObservationItems: HealthObservationItem[] = [],
) {
  return {
    feeding: new Map(feedingDetails.map((detail) => [detail.eventId, detail])),
    diapers: new Map(diaperDetails.map((detail) => [detail.eventId, detail])),
    measurements: new Map(measurementDetails.map((detail) => [detail.eventId, detail])),
    observations: new Map(healthObservationItems.map((detail) => [detail.eventId, detail])),
    segments: feedingSegments.reduce((map, segment) => {
      const current = map.get(segment.eventId) ?? [];
      current.push(segment);
      map.set(segment.eventId, current);
      return map;
    }, new Map<string, FeedingSegment[]>()),
  };
}

const observationShortLabels: Record<ObservationCode, { ko: string; ja: string }> = {
  ALERTNESS: { ko: "깨우기 어려움", ja: "起こしにくい" }, FEEDING_BEHAVIOR: { ko: "수유 행동 변화", ja: "授乳の様子の変化" },
  VOMITING: { ko: "구토", ja: "嘔吐" }, SKIN: { ko: "피부색 변화", ja: "皮膚の色の変化" }, BREATHING: { ko: "호흡 변화", ja: "呼吸の変化" },
  RASH: { ko: "발진", ja: "発疹" }, OTHER: { ko: "기타 특이사항", ja: "その他の特記事項" }, RECORDING_INCOMPLETE: { ko: "기록 누락 표시", ja: "記録漏れの印" },
};

function recordCopy(event: CareEvent, locale: Locale, maps: ReturnType<typeof eventMaps>, now = Date.now()) {
  if (isExtraEventType(event.eventType)) {
    const kind = event.eventType === "SOLID_FOOD" ? "solid-food" : event.eventType.toLowerCase();
    return { kind, extraKind: event.eventType, title: extraRecordTitle(event.eventType, locale), detail: extraRecordValue(event.extra) };
  }
  if (event.eventType === "SLEEP") {
    const seconds = Math.max(0, ((event.endedAt ? Date.parse(event.endedAt) : now) - Date.parse(event.occurredAt)) / 1000);
    const duration = formatSleepDuration(seconds, locale);
    const kind = completedSleepKind(event);
    return { kind: "sleep" as const, title: kind ? sleepKindLabel(kind, locale) : copy[locale].sleepFilter, detail: event.endedAt ? duration : (locale === "ko" ? `${duration} · 수면 중` : `${duration}・睡眠中`) };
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
    const parts = [detail?.hasUrine ? copy[locale].urine : null, detail?.hasStool ? copy[locale].stool : null].filter(Boolean);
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

function syncTimeLabel(value: string | null | undefined, locale: Locale) {
  if (!value) return locale === "ko" ? "아직 없음" : "まだありません";
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function backupTimeLabel(value: string, locale: Locale) {
  const formatted = new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
  return locale === "ko" ? `마지막 파일 저장 요청: ${formatted}` : `最終ファイル保存: ${formatted}`;
}

function nextFeedingBasis(estimate: NextFeedingEstimate, locale: Locale) {
  const interval = formatFeedingInterval(estimate.intervalMinutes, locale);
  const source = estimate.source === "FORMULA"
    ? (locale === "ko" ? "마지막 분유 수유 후" : "最後のミルクから")
    : (locale === "ko" ? "마지막 모유 수유 후" : "最後の母乳授乳から");
  return locale === "ko" ? `${source} ${interval}` : `${source}${interval}`;
}

function homeSummaryTime(iso: string, now: number, locale: Locale) {
  const clock = formatClock(iso, locale);
  const day = localDateKey(iso);
  if (day === localDateKey(now)) return clock;
  const date = day === localDateKey(now + TOKYO_DAY_MS)
    ? (locale === "ko" ? "내일" : "明日")
    : timelineDateLabel(iso, now, locale);
  return `${date} ${clock}`;
}

function wakeElapsedLabel(elapsedMs: number, locale: Locale) {
  if (elapsedMs < 60_000) return locale === "ko" ? "방금 깼어요" : "起きたばかり";
  const duration = formatHoursMinutes(elapsedMs / 1000, locale);
  return locale === "ko" ? `깬 지 ${duration}` : `起きてから${duration}`;
}

export function BebeStatApp({ appVersion, scopeId = LOCAL_SCOPE_ID, actorId = null, familyRecorders = [], authEmail = "", role = null, onCreateInvite, onSignOut }: { appVersion: string; scopeId?: string; actorId?: string | null; familyRecorders?: FamilyRecorder[]; authEmail?: string; role?: FamilyRole | null; onCreateInvite?: (email: string) => Promise<FamilyInvite>; onSignOut?: () => Promise<void> }) {
  const syncNow = useRemoteSync(scopeId === LOCAL_SCOPE_ID ? null : scopeId);
  const requestAutomaticSync = useCallback(() => { void syncNow().catch(() => undefined); }, [syncNow]);
  const requestManualSync = useCallback(() => { void syncNow({ manual: true }).catch(() => undefined); }, [syncNow]);
  // Restore can enqueue a large backlog. Send one bounded pass immediately;
  // visible 30-second sync passes resume the remainder without a request burst.
  const syncRestoredBackup = useCallback(() => {
    void synchronizeRestoredBacklog(syncNow).catch(() => undefined);
  }, [syncNow]);
  const data = useCareData(scopeId, requestAutomaticSync, actorId);
  const [locale, setLocale] = useState<Locale>("ko");
  const [themePreference, setThemePreference] = useState<ThemePreference>("system");
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);
  const [view, setView] = useState<View>("home");
  const timerViewRestoredRef = useRef(false);
  const previousActiveTimerIdRef = useRef<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [timelineWindow, setTimelineWindow] = useState({ key: "", days: 7 });
  const [expandedRecord, setExpandedRecord] = useState<string | null>(null);
  const [entrySheet, setEntrySheet] = useState<EntrySheet>(null);
  const [outfitProposal, setOutfitProposal] = useState<OutfitProposal | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [snackbar, setSnackbar] = useState<Snackbar | null>(null);
  const [bottleOwner, setBottleOwner] = useState<{ scopeId: string; babyId: string } | null>(null);
  const [babyName, setBabyName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [birthTime, setBirthTime] = useState("");
  const [tick, setTick] = useState(() => Date.now());
  const autoFinishedTimerIdsRef = useRef(new Set<string>());
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [familyInvite, setFamilyInvite] = useState<FamilyInvite | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [babyDeleteConfirm, setBabyDeleteConfirm] = useState<string | null>(null);
  const [analysisRange, setAnalysisRange] = useState<AnalysisRange>("TODAY");
  const t = copy[locale];
  const theme = resolveTheme(themePreference, systemPrefersDark);
  const activeBaby = data.snapshot.babies.find((baby) => baby.id === data.snapshot.activeBabyId) ?? null;
  const childPhotosEnabled = process.env.NEXT_PUBLIC_BEBESTAT_CHILD_PHOTOS_ENABLED === "true";
  const photoFamily = scopeId === LOCAL_SCOPE_ID ? null : scopeId;
  const photoKey = JSON.stringify([photoFamily, actorId, activeBaby?.id ?? null]);
  const canEditPhoto = childPhotosEnabled && (photoFamily ? (role === "owner" || role === "parent") : actorId === null);
  const photoOnScreen = view === "home" || view === "settings";
  const [photoCrop, setPhotoCrop] = useState<{ key: string; file: File; revision: string } | null>(null);
  const [photoResult, setPhotoResult] = useState<{ key: string; text: string } | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{ key: string; url: string } | null>(null);
  const photoFile = useRef<HTMLInputElement>(null);
  const photoSelection = useRef<{ key: string; revision: string } | null>(null);
  const photo = useChildPhoto(childPhotosEnabled && photoOnScreen && activeBaby
    ? { family: photoFamily, actor: actorId, baby: activeBaby.id }
    : null);
  const openPhotoCrop = view === "settings" && canEditPhoto && photoCrop?.key === photoKey ? photoCrop : null;
  const openPhotoPreview = view === "home" && photo.url !== null && photoPreview?.key === photoKey && photoPreview.url === photo.url;
  useEffect(() => () => {
    photoSelection.current = null;
    setPhotoCrop(null);
    setPhotoResult(null);
  }, [photoKey, view, canEditPhoto]);
  useEffect(() => () => {
    setPhotoPreview(null);
  }, [photoKey, view, photo.url]);
  useEffect(() => {
    const clearPointerFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      document.querySelectorAll<HTMLElement>("[data-pointer-focus]").forEach((element) => {
        delete element.dataset.pointerFocus;
      });
    };
    document.addEventListener("keydown", clearPointerFocus, true);
    return () => document.removeEventListener("keydown", clearPointerFocus, true);
  }, []);
  const currentOutfitProposal = view === "home" && outfitProposal?.scopeId === scopeId && outfitProposal.babyId === activeBaby?.id ? outfitProposal : null;
  useEntrySheetBehavior(entrySheet !== null || editingId !== null || currentOutfitProposal !== null || openPhotoCrop !== null || openPhotoPreview);
  const timelineWindowKey = `${activeBaby?.id ?? "none"}:${filter}`;
  const timelineWindowDays = timelineWindow.key === timelineWindowKey ? timelineWindow.days : 7;
  const timelineCutoff = timelineCutoffForDays(tick, timelineWindowDays);
  const timelineSnapshot = useTimelineData(scopeId, tick ? activeBaby?.id ?? null : null, timelineCutoff, filter === "all" ? null : filterEventTypes[filter]);
  const timelineMaps = useMemo(
    () => eventMaps(timelineSnapshot.feedingDetails, timelineSnapshot.feedingSegments, timelineSnapshot.diaperDetails, timelineSnapshot.measurementDetails, timelineSnapshot.healthObservationItems),
    [timelineSnapshot.diaperDetails, timelineSnapshot.feedingDetails, timelineSnapshot.feedingSegments, timelineSnapshot.healthObservationItems, timelineSnapshot.measurementDetails],
  );
  const activeTimer = data.snapshot.activeTimers.find((timer) => timer.babyId === activeBaby?.id) ?? null;
  const activeTimerId = activeTimer?.eventId ?? null;
  const activeSleep = data.snapshot.events.find((event) => event.babyId === activeBaby?.id && event.eventType === "SLEEP" && !event.endedAt) ?? null;
  const maps = useMemo(
    () => eventMaps(data.snapshot.feedingDetails, data.snapshot.feedingSegments, data.snapshot.diaperDetails, data.snapshot.measurementDetails, data.snapshot.healthObservationItems),
    [data.snapshot],
  );
  const babyEvents = useMemo(() => data.snapshot.events.filter((event) => event.babyId === activeBaby?.id), [activeBaby?.id, data.snapshot.events]);
  const sleepEndTimes = useMemo(() => completedSleepEndTimes(babyEvents), [babyEvents]);
  const incompleteRanges = useMemo(() => activeBaby
    ? recordingIncompleteRanges(data.snapshot, activeBaby.id)
    : [], [activeBaby, data.snapshot]);
  const timerSegments = activeTimer ? maps.segments.get(activeTimer.eventId) ?? [] : [];
  const clockOffset = data.snapshot.syncState?.serverClockOffsetMs;
  const timerNow = tick + (Number.isFinite(clockOffset) ? clockOffset ?? 0 : 0);
  const activeSleepSeconds = activeSleep ? Math.max(0, Math.floor((timerNow - Date.parse(activeSleep.occurredAt)) / 1000)) : 0;
  const timerTotals = sideTotals(timerSegments, timerNow);
  const totalSeconds = timerTotals.LEFT + timerTotals.RIGHT;
  const { status: wakeStatus, request: requestWakeLock, release: releaseWakeLock } = useWakeLock(view === "timer" && Boolean(activeTimer) && !activeTimer?.paused);
  const remoteEnabled = scopeId !== LOCAL_SCOPE_ID;
  const feedingNotificationsConfigured = Boolean(process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY);
  const validationNow = Math.floor(tick / 60_000) * 60_000;
  const nextFeeding = useMemo(() => activeBaby
    ? nextFeedingEstimate(data.snapshot, activeBaby.id, tick, feedingIntervalsForBaby(data.snapshot.feedingIntervals, activeBaby.id))
    : null, [activeBaby, data.snapshot, tick]);
  const validationIssues = useMemo(() => getCareValidationIssues(data.snapshot, validationNow), [data.snapshot, validationNow]);
  const attentionCount = validationIssues.length;
  const syncLabel = attentionCount > 0 ? (locale === "ko" ? `확인 필요 ${attentionCount}건` : `要確認 ${attentionCount}件`)
    : !remoteEnabled ? t.savedLocal
    : data.snapshot.conflictCount > 0 ? (locale === "ko" ? `충돌 ${data.snapshot.conflictCount}건` : `競合 ${data.snapshot.conflictCount}件`)
    : data.snapshot.syncState?.status === "SYNCING" ? (locale === "ko" ? "동기화 중" : "同期中")
    : data.snapshot.syncState?.status === "OFFLINE" ? (locale === "ko" ? "오프라인 저장" : "オフライン保存")
    : data.snapshot.syncState?.status === "ERROR" ? (locale === "ko" ? "동기화 확인" : "同期を確認")
    : data.snapshot.pendingCount > 0 ? (locale === "ko" ? `대기 ${data.snapshot.pendingCount}건` : `待機 ${data.snapshot.pendingCount}件`)
    : (locale === "ko" ? "동기화됨" : "同期済み");

  useEffect(() => {
    if (!data.ready) return;
    const previousId = previousActiveTimerIdRef.current;
    previousActiveTimerIdRef.current = activeTimerId;
    if (!activeTimerId) {
      window.sessionStorage.removeItem(TIMER_HOME_STORAGE_KEY);
      if (previousId) setView((current) => current === "timer" ? "home" : current);
    } else if (!timerViewRestoredRef.current && window.sessionStorage.getItem(TIMER_HOME_STORAGE_KEY) !== activeTimerId) {
      setView("timer");
    }
    timerViewRestoredRef.current = true;
  }, [activeTimerId, data.ready]);

  useEffect(() => {
    const storage = window.localStorage;
    const preferences = readDevicePreferences(storage);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applySystemTheme = (event: MediaQueryListEvent | MediaQueryList) => setSystemPrefersDark(event.matches);
    const timeout = window.setTimeout(() => {
      setLocale(preferences.locale);
      setThemePreference(preferences.theme);
      setLastBackupAt(storage.getItem(LAST_BACKUP_AT_STORAGE_KEY));
      applySystemTheme(media);
    }, 0);
    media.addEventListener("change", applySystemTheme);
    return () => {
      window.clearTimeout(timeout);
      media.removeEventListener("change", applySystemTheme);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = documentLanguage(locale);
  }, [locale]);

  useEffect(() => {
    const stored = window.localStorage.getItem("bebestat-analysis-range");
    if (stored !== "TODAY" && stored !== "LAST_24_HOURS" && stored !== "SEVEN_DAYS") return;
    const timeout = window.setTimeout(() => setAnalysisRange(stored), 0);
    return () => window.clearTimeout(timeout);
  }, []);

  function changeAnalysisRange(nextRange: AnalysisRange) {
    setAnalysisRange(nextRange);
    window.localStorage.setItem("bebestat-analysis-range", nextRange);
  }

  useEffect(() => {
    const update = () => setTick(Date.now());
    const timeout = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const frameScreen = document.querySelector<HTMLElement>(".app-frame > .screen");
    const animationFrame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "instant" });
      frameScreen?.scrollTo({ top: 0, behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(animationFrame);
  }, [view]);

  useEffect(() => {
    if (!snackbar) return;
    const timeout = window.setTimeout(() => setSnackbar(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [snackbar]);

  useEffect(() => {
    if (entrySheet === "bottle" || (!entrySheet && !editingId)) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setEntrySheet(null); setEditingId(null); }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [editingId, entrySheet]);

  const { finishBreastFeeding } = data;
  const { activeTimers } = data.snapshot;
  useEffect(() => {
    const attempted = autoFinishedTimerIdsRef.current;
    for (const eventId of attempted) {
      if (!activeTimers.some((timer) => timer.eventId === eventId)) attempted.delete(eventId);
    }
    for (const timer of activeTimers) {
      if (attempted.has(timer.eventId) || !breastFeedingLimitReachedAt(maps.segments.get(timer.eventId) ?? [], timerNow)) continue;
      // Attempt once per timer; storage errors stay visible for manual completion.
      attempted.add(timer.eventId);
      void finishBreastFeeding(timer.eventId).then(() => {
        setSnackbar({ message: locale === "ko" ? "수유 시간이 30분이 되어 자동으로 종료하고 기록했어요." : "授乳時間が30分になったため、自動で終了して記録しました。" });
      }).catch(() => undefined);
    }
  }, [activeTimers, finishBreastFeeding, locale, maps.segments, timerNow]);

  function showSaved(message: string, action?: string, onAction?: () => void) {
    setSnackbar({ message, action, onAction });
  }

  function showSimpleSaved(message: string) {
    setSnackbar({ message, dismissOnNavigate: true });
  }

  function changeLocale(nextLocale: Locale) {
    setLocale(nextLocale);
    saveLocale(window.localStorage, nextLocale);
    setSnackbar(null);
  }

  function changeTheme(nextTheme: ThemePreference) {
    setThemePreference(nextTheme);
    saveThemePreference(window.localStorage, nextTheme);
  }

  function openBabyEntry() {
    setBabyName(locale === "ko" ? `아기 ${data.snapshot.babies.length + 1}` : `赤ちゃん ${data.snapshot.babies.length + 1}`);
    setBirthDate("");
    setBirthTime("");
    setEntrySheet("baby");
  }

  async function createBaby() {
    if (!birthDate) return;
    await data.createBaby({ displayName: babyName, birthDate, birthTime: birthTime || null });
    setEntrySheet(null);
    showSaved(locale === "ko" ? `${babyName || "아기"}의 기록을 시작해요` : `${babyName || "赤ちゃん"}の記録を始めます`);
  }

  async function archiveBaby(baby: Baby) {
    try {
      await data.archiveBaby(baby.id);
      setBabyDeleteConfirm(null);
      showSaved(locale === "ko"
        ? `${baby.displayName}를 목록에서 삭제했어요. 기록은 안전하게 보관돼요.`
        : `${baby.displayName}を一覧から削除しました。記録は安全に保管されます。`);
    } catch (cause) {
      showSaved(cause instanceof Error ? cause.message : (locale === "ko" ? "아이를 삭제하지 못했어요" : "赤ちゃんを削除できませんでした"));
    }
  }

  async function quickDiaper(kind: "urine" | "stool") {
    if (!activeBaby) return;
    const eventId = await data.recordDiaper({ babyId: activeBaby.id, occurredAt: new Date().toISOString(), hasUrine: kind === "urine", hasStool: kind === "stool" });
    const addOther = async () => {
      await data.addToDiaper(eventId, kind === "urine" ? "stool" : "urine");
      setSnackbar({ message: locale === "ko" ? "한 기저귀에 함께 기록했어요" : "同じおむつに追加しました" });
    };
    showSaved(
      kind === "urine" ? (locale === "ko" ? `${activeBaby.displayName} · 소변을 기록했어요` : `${activeBaby.displayName} · おしっこを記録しました`) : (locale === "ko" ? `${activeBaby.displayName} · 대변을 기록했어요` : `${activeBaby.displayName} · うんちを記録しました`),
      kind === "urine" ? t.togetherStool : t.togetherUrine,
      () => { void addOther(); },
    );
  }

  function openBottleEntry() {
    if (!activeBaby) return;
    setBottleOwner({ scopeId, babyId: activeBaby.id });
    setEntrySheet("bottle");
  }

  function closeBottleEntry() {
    setEntrySheet(null);
    setBottleOwner(null);
  }

  async function saveBottle(input: BottleDraft) {
    if (entrySheet !== "bottle" || !bottleOwner || bottleOwner.scopeId !== scopeId || bottleOwner.babyId !== activeBaby?.id) {
      throw new Error("Bottle draft no longer matches the active profile");
    }
    const amount = Number(input.amount);
    const duration = bottleDurationFromParts(input.minutes, input.seconds);
    if (!duration.valid || (!input.unknown && (input.amount === "" || !Number.isFinite(amount) || amount < 0))) return;
    await data.recordBottle({ babyId: bottleOwner.babyId, occurredAt: new Date().toISOString(), consumedMl: input.unknown ? null : amount, amountKnown: !input.unknown, milkType: input.milkType, durationSeconds: duration.value });
    closeBottleEntry();
    const milkLabel = input.milkType === "EXPRESSED_BREAST_MILK" ? (locale === "ko" ? "유축 모유" : "搾母乳") : (locale === "ko" ? "분유" : "ミルク");
    const message = input.unknown
      ? (locale === "ko" ? `${activeBaby.displayName} · ${milkLabel}를 양 모름으로 기록했어요` : `${activeBaby.displayName}・${milkLabel}を量不明で記録しました`)
      : (locale === "ko" ? `${activeBaby.displayName} · ${milkLabel} ${amount}ml를 기록했어요` : `${activeBaby.displayName}・${milkLabel}${amount}mlを記録しました`);
    showSimpleSaved(message);
  }

  async function startTimer(side: "LEFT" | "RIGHT") {
    if (!activeBaby) return;
    setEntrySheet(null);
    openTimer();
    await data.startBreastFeeding(activeBaby.id, side);
    void requestWakeLock();
  }

  async function finishTimer() {
    if (!activeTimer) return;
    const minutes = Math.max(1, Math.floor(Math.min(totalSeconds, 1800) / 60));
    await data.finishBreastFeeding(activeTimer.eventId);
    await releaseWakeLock();
    setView("home");
    showSaved(locale === "ko" ? `수유 ${minutes}분을 기록했어요` : `授乳 ${minutes}分を記録しました`);
  }

  async function toggleSleep() {
    if (!activeBaby) return;
    if (activeSleep) {
      await data.finishSleep(activeSleep.id);
      showSaved(locale === "ko" ? `${activeBaby.displayName} · 수면을 종료했어요` : `${activeBaby.displayName}・睡眠を終了しました`);
      return;
    }
    await data.startSleep(activeBaby.id);
    showSaved(locale === "ko" ? `${activeBaby.displayName} · 수면을 시작했어요` : `${activeBaby.displayName}・睡眠を開始しました`);
  }

  function openTimer() {
    window.sessionStorage.removeItem(TIMER_HOME_STORAGE_KEY);
    setView("timer");
  }

  function navigate(next: Exclude<View, "timer">) {
    if (next === "home" && activeTimerId) window.sessionStorage.setItem(TIMER_HOME_STORAGE_KEY, activeTimerId);
    if (next !== view) setSnackbar((current) => current?.dismissOnNavigate ? null : current);
    setView(next);
    setExpandedRecord(null);
    setOutfitProposal(null);
  }

  async function signOut() {
    if (!onSignOut) return;
    if (data.snapshot.pendingCount > 0) {
      showSaved(locale === "ko" ? "동기화 대기 기록이 있어요. 먼저 서버에 저장해주세요." : "同期待ちの記録があります。先にサーバーへ保存してください。", locale === "ko" ? "지금 동기화" : "今すぐ同期", requestManualSync);
      return;
    }
    if (!logoutConfirm) { setLogoutConfirm(true); return; }
    try { await onSignOut(); } catch (cause) { showSaved(cause instanceof Error ? cause.message : (locale === "ko" ? "로그아웃하지 못했어요" : "ログアウトできませんでした")); }
  }

  async function createFamilyInvite() {
    if (!onCreateInvite) return;
    setInviteBusy(true);
    setInviteError("");
    try {
      const invite = await onCreateInvite(inviteEmail);
      setFamilyInvite(invite);
    } catch (cause) {
      setFamilyInvite(null);
      setInviteError(cause instanceof Error ? cause.message : (locale === "ko" ? "초대코드를 만들지 못했어요." : "招待コードを作成できませんでした。"));
    } finally {
      setInviteBusy(false);
    }
  }

  async function copyInviteCode() {
    if (!familyInvite) return;
    try {
      await navigator.clipboard.writeText(familyInvite.code);
      showSaved(locale === "ko" ? "초대코드를 복사했어요" : "招待コードをコピーしました");
    } catch {
      setInviteError(locale === "ko" ? "복사하지 못했어요. 코드를 직접 전달해주세요." : "コピーできませんでした。コードを直接共有してください。");
    }
  }

  if (!data.ready) return <AppShell theme={theme}><div className="loading-state"><Image src={appIcon} unoptimized alt="" width="64" height="64" preload /><strong>BebeStat</strong><span>{locale === "ko" ? "기록을 준비하고 있어요" : "記録を準備しています"}</span></div></AppShell>;

  if (data.error && data.snapshot.babies.length === 0) {
    return <AppShell theme={theme}><div className="loading-state error-state"><strong>{locale === "ko" ? "기록을 열지 못했어요" : "記録を開けませんでした"}</strong><span>{data.error}</span><button onClick={() => window.location.reload()}>{locale === "ko" ? "다시 시도" : "再試行"}</button></div></AppShell>;
  }

  if (!activeBaby) {
    return <AppShell theme={theme}><Onboarding locale={locale} scopeId={scopeId} canRestore={role === "owner"} babyName={babyName} setBabyName={setBabyName} birthDate={birthDate} setBirthDate={setBirthDate} birthTime={birthTime} setBirthTime={setBirthTime} onSubmit={createBaby} onRestored={syncRestoredBackup} onLocale={changeLocale} /></AppShell>;
  }

  const timelineRecords = timelineSnapshot.events;
  const hasOlderTimelineRecords = timelineSnapshot.hasOlder;
  const incompleteRange = incompleteRanges.find(({ start, end }) =>
    rangesOverlap(start, end, tick - RECORDING_INCOMPLETE_WINDOW_MS, tick)) ?? null;
  const wakeAt = view === "home" && !activeSleep ? sleepEndTimes.find((end) => end <= timerNow) : undefined;
  const wakeTime = wakeAt === undefined ? null : new Date(wakeAt).toISOString();
  const wakeElapsed = wakeAt !== undefined && timerNow - wakeAt <= TOKYO_DAY_MS
    && !incompleteRanges.some(({ start, end }) => rangesOverlap(start, end, wakeAt, timerNow))
    ? wakeElapsedLabel(timerNow - wakeAt, locale)
    : null;
  const timelineGroups = groupTimelineEvents(timelineRecords, tick, locale);

  return (
    <AppShell theme={theme}>
      {data.error && <div className="local-error" role="alert"><span>{data.error}</span><button onClick={data.clearError}>{t.close}</button></div>}

      {view === "home" && (
        <div className="screen screen-home">
          <header className="app-header">
            <div className="baby-picker-group">
              {photo.url && (
                <button
                  type="button"
                  className="baby-picker-photo-button"
                  aria-label={locale === "ko" ? `${activeBaby.displayName} 프로필 사진 크게 보기` : `${activeBaby.displayName}のプロフィール写真を拡大表示`}
                  onPointerDown={(event) => {
                    event.currentTarget.dataset.pointerFocus = "true";
                  }}
                  onBlur={(event) => {
                    if (!openPhotoPreview) delete event.currentTarget.dataset.pointerFocus;
                  }}
                  onClick={() => {
                    if (photo.url) setPhotoPreview({ key: photoKey, url: photo.url });
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- authenticated, transient Blob not an optimizer route */}
                  <img className="baby-picker-photo" src={photo.url} width={30} height={30} alt="" />
                </button>
              )}
              <label className="baby-picker">
                <span className="sr-only">{locale === "ko" ? "아이 선택" : "赤ちゃんを選択"}</span>
                <select
                  value={activeBaby.id}
                  onPointerDown={(event) => {
                    event.currentTarget.dataset.pointerFocus = "true";
                  }}
                  onBlur={(event) => {
                    delete event.currentTarget.dataset.pointerFocus;
                  }}
                  onChange={(event) => void data.setActiveBaby(event.target.value)}
                >
                  {data.snapshot.babies.map((baby) => <option value={baby.id} key={baby.id}>{baby.displayName}</option>)}
                </select>
                <ChevronIcon />
              </label>
            </div>
            <button className="sync-status" type="button" onClick={attentionCount > 0 ? () => navigate("issues") : remoteEnabled ? requestManualSync : undefined} aria-label={attentionCount > 0 ? (locale === "ko" ? "확인 필요한 기록 보기" : "確認が必要な記録を表示") : remoteEnabled ? (locale === "ko" ? "지금 동기화" : "今すぐ同期") : undefined}><i><CheckIcon /></i>{syncLabel}</button>
          </header>
          <p className="baby-age">{babyAgeLabel(activeBaby, locale)}</p>

          {activeTimer && (
            <button className="active-timer-banner" onClick={openTimer}>
              <span><ClockIcon />{t.feedingNow}</span><strong>{formatDuration(totalSeconds)} · {t.breastContinue}</strong>
            </button>
          )}
          {activeSleep && <div className="active-sleep-card">
            <button className="active-sleep-banner" onClick={() => void toggleSleep().catch(() => undefined)}>
              <span><MoonIcon />{locale === "ko" ? `수면 기록 중 · ${formatClock(activeSleep.occurredAt, locale)} 시작` : `睡眠記録中・${formatClock(activeSleep.occurredAt, locale)}開始`}</span><strong>{formatSleepDuration(activeSleepSeconds, locale)} · {locale === "ko" ? "잠에서 깼어요" : "起きました"}</strong>
            </button>
          </div>}

          {nextFeeding && <section className="next-feeding-estimate" aria-labelledby="next-feeding-title">
            <div><p id="next-feeding-title">{locale === "ko" ? "다음 수유 예상" : "次の授乳予想"}</p><strong>{homeSummaryTime(new Date(nextFeeding.expectedAt).toISOString(), tick, locale)}</strong></div>
            <span>{nextFeedingBasis(nextFeeding, locale)}{tick > nextFeeding.expectedAt ? (locale === "ko" ? " · 예상 시간이 지났어요" : "・予想時刻を過ぎています") : ""}</span>
            <small>{locale === "ko" ? "마지막 수유 시작 시각을 기준으로 단순 계산한 시간이에요." : "前回の授乳開始時刻から単純計算した時刻です。"}</small>
          </section>}

          {wakeTime && <section className="last-wake-summary" aria-labelledby="last-wake-title">
            <div><p id="last-wake-title">{locale === "ko" ? "마지막 기상" : "最後の起床"}</p><time dateTime={wakeTime}>{homeSummaryTime(wakeTime, timerNow, locale)}</time></div>
            {wakeElapsed && <span>{wakeElapsed}</span>}
          </section>}

          <section className="quick-section" aria-labelledby="quick-title">
            <p className="eyebrow" id="quick-title">{t.quick} · {activeBaby.displayName}</p>
            <div className="quick-grid home-record-grid">
              <button className="quick-action quick-primary" onClick={() => activeTimer ? openTimer() : setEntrySheet("breast")}><ClockIcon /><span>{activeTimer ? t.breastContinue : t.breastStart}</span></button>
              <button className="quick-action record-bottle" onClick={openBottleEntry}><BottleIcon /><span>{t.bottle}</span></button>
              <button className="quick-action record-solid-food" onClick={() => setEntrySheet("SOLID_FOOD")}><ExtraRecordIcon kind="SOLID_FOOD" /><span>{extraRecordTitle("SOLID_FOOD", locale)}</span></button>
              <button className={`quick-action record-sleep${activeSleep ? " quick-sleeping" : ""}`} onClick={() => void toggleSleep().catch(() => undefined)}><MoonIcon /><span>{activeSleep ? (locale === "ko" ? "수면 종료" : "睡眠終了") : (locale === "ko" ? "수면 시작" : "睡眠開始")}</span></button>
              <button className="quick-action" data-diaper="urine" onClick={() => void quickDiaper("urine")}><DropIcon /><span>{t.urine}</span></button>
              <button className="quick-action" data-diaper="stool" onClick={() => void quickDiaper("stool")}><DiaperIcon /><span>{t.stool}</span></button>
              <button className="quick-action record-supplement" onClick={() => setEntrySheet("SUPPLEMENT")}><ExtraRecordIcon kind="SUPPLEMENT" /><span>{extraRecordTitle("SUPPLEMENT", locale)}</span></button>
              <button className="quick-action record-growth" onClick={() => setEntrySheet("GROWTH")}><ExtraRecordIcon kind="GROWTH" /><span>{extraRecordTitle("GROWTH", locale)}</span></button>
              <button className="quick-action" onClick={() => setEntrySheet("other")}><PlusIcon /><span>{locale === "ko" ? "다른 기록" : "その他"}</span></button>
            </div>
          </section>

          <OutfitCard key={`${scopeId}:${activeBaby.id}`} baby={activeBaby} locale={locale} now={tick} scopeId={scopeId} onProposal={setOutfitProposal} />

          <section className="recent-section" aria-labelledby="recent-title">
            <div className="section-heading"><p className="eyebrow" id="recent-title">{t.recent}</p><button onClick={() => navigate("timeline")}>{t.seeAll}</button></div>
            <RecordList events={babyEvents.slice(0, 3)} locale={locale} maps={maps} familyRecorders={familyRecorders} localOnly={!remoteEnabled} expandedRecord={expandedRecord} setExpandedRecord={setExpandedRecord} onEdit={setEditingId} now={tick} />
            {babyEvents.length === 0 && <EmptyRecords locale={locale} />}
          </section>
        </div>
      )}

      {view === "timer" && activeTimer && (
        <div className="screen timer-screen">
          <header className="timer-header">
            <button className="icon-button" aria-label={locale === "ko" ? "뒤로" : "戻る"} onClick={() => navigate("home")}><ArrowLeftIcon /></button>
            <span>{activeBaby.displayName}</span>
            <span className="wake-status"><i />{wakeStatus === "unavailable" ? t.wakeUnavailable : wakeStatus === "active" ? t.screenOn : t.wakePending}</span>
          </header>
          <div className="timer-state"><span>{t.feedingNow}</span><strong>{activeTimer.paused ? (locale === "ko" ? "잠시 멈춤" : "一時停止中") : activeTimer.activeSide === "LEFT" ? t.leftFeed : t.rightFeed}</strong></div>
          <div className="timer-clock">
            <span>{activeTimer.activeSide === "LEFT" ? t.left : t.right}</span>
            <strong>{formatDuration(activeTimer.activeSide === "LEFT" ? timerTotals.LEFT : timerTotals.RIGHT)}</strong>
            <small>{t.total} {formatDuration(totalSeconds)}</small>
          </div>
          <div className="side-switch" role="group" aria-label={locale === "ko" ? "수유 방향" : "授乳側"}>
            <button className={activeTimer.activeSide === "LEFT" ? "active" : ""} onClick={() => void data.switchBreastSide(activeTimer.eventId, "LEFT")}><span>{t.left}</span><strong>{formatDuration(timerTotals.LEFT)}</strong></button>
            <button className={activeTimer.activeSide === "RIGHT" ? "active" : ""} onClick={() => void data.switchBreastSide(activeTimer.eventId, "RIGHT")}><span>{t.right}</span><strong>{formatDuration(timerTotals.RIGHT)}</strong></button>
          </div>
          <div className="timer-actions">
            <button className="timer-secondary" onClick={() => void (activeTimer.paused ? data.resumeBreastFeeding(activeTimer.eventId) : data.pauseBreastFeeding(activeTimer.eventId))}>{activeTimer.paused ? t.resume : t.pause}</button>
            <button className="timer-finish" onClick={() => void finishTimer()}>{t.finish}</button>
          </div>
          <p className="timer-note">{t.timerNote}</p>
        </div>
      )}

      {view === "timeline" && (
        <div className="screen timeline-screen">
          <header className="title-header"><div><p>{activeBaby.displayName}</p><h1>{t.timeline}</h1></div><button className="add-record-button" onClick={openBabyEntry}><PlusIcon />{t.addBaby}</button></header>
          <div className="filter-row" role="group" aria-label={locale === "ko" ? "기록 종류" : "記録の種類"}>
            {([
              ["all", t.all],
              ["feeding", t.feedingFilter],
              ["diaper", t.diaperFilter],
              ["sleep", t.sleepFilter],
              ["measurement", t.measurementFilter],
              ["observation", t.observationFilter],
            ] as const).map(([value, label]) => <button key={value} className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => { setFilter(value); setExpandedRecord(null); }}>{label}</button>)}
          </div>
          <p className="timeline-range-label">{locale === "ko" ? `최근 ${timelineWindowDays}일` : `直近${timelineWindowDays}日間`}</p>
          {timelineGroups.map((group) => <section className="timeline-date-group" key={group.key}>
            <p className="date-label">{group.label}</p>
            <RecordList events={group.events} locale={locale} maps={timelineMaps} familyRecorders={familyRecorders} localOnly={!remoteEnabled} expandedRecord={expandedRecord} setExpandedRecord={setExpandedRecord} onEdit={setEditingId} now={tick} detailed />
          </section>)}
          {timelineRecords.length === 0 && <EmptyRecords locale={locale} />}
          {hasOlderTimelineRecords && <button className="timeline-load-more" type="button" onClick={() => setTimelineWindow({ key: timelineWindowKey, days: timelineWindowDays + 7 })}>{locale === "ko" ? "이전 7일 더 보기" : "さらに前の7日間を表示"}</button>}
        </div>
      )}

      {view === "analysis" && <AnalysisView locale={locale} baby={activeBaby} snapshot={data.snapshot} now={tick} range={analysisRange} onRangeChange={changeAnalysisRange} onEditEvent={setEditingId} incompleteRange={incompleteRange} onToggleIncomplete={async () => {
        if (incompleteRange) {
          await data.deleteEvent(incompleteRange.eventId);
        } else {
          const end = Date.now();
          await data.recordObservation({
            babyId: activeBaby.id,
            occurredAt: new Date(end - RECORDING_INCOMPLETE_WINDOW_MS).toISOString(),
            endedAt: new Date(end).toISOString(),
            code: "RECORDING_INCOMPLETE",
          });
        }
        showSaved(incompleteRange ? (locale === "ko" ? "기록 누락 표시를 취소했어요" : "記録漏れの印を取り消しました") : (locale === "ko" ? "직전 24시간을 비교 기준에서 제외했어요" : "直前の24時間を比較基準から除外しました"));
      }} />}


      {view === "development" && <DevelopmentGuidesView baby={activeBaby} locale={locale} now={tick} initialGuide={null} onBack={() => navigate("settings")} />}

      {view === "issues" && <DataIssuesView locale={locale} babies={data.snapshot.babies} issues={validationIssues} blockedCount={data.snapshot.blockedCount} onBack={() => navigate("settings")} onOpen={setEditingId} onDelete={async (eventId) => {
        await data.deleteEvent(eventId);
        showSaved(locale === "ko" ? "문제가 있던 기록을 삭제했어요" : "問題のある記録を削除しました", t.undone, () => { void data.restoreEvent(eventId); setSnackbar(null); });
      }} />}

      {view === "settings" && (
        <div className="screen settings-screen">
          <header className="title-header"><div><p>BebeStat</p><h1>{t.preferences}</h1></div><Image src={appIcon} unoptimized alt="" width="48" height="48" /></header>
          <section className="setting-section">
            <div className="setting-copy"><strong>{t.language}</strong><span>{locale === "ko" ? "이 기기에서 사용할 언어예요" : "この端末で使用する言語です"}</span></div>
            <div className="segmented-control"><button className={locale === "ko" ? "active" : ""} onClick={() => changeLocale("ko")}>한국어</button><button className={locale === "ja" ? "active" : ""} onClick={() => changeLocale("ja")}>日本語</button></div>
          </section>
          <section className="setting-section">
            <div className="setting-copy"><strong>{t.theme}</strong><span>{locale === "ko" ? "새벽에는 어두운 화면을 권장해요" : "夜間はダーク画面がおすすめです"}</span></div>
            <div className="theme-options"><button className={themePreference === "system" ? "active" : ""} aria-pressed={themePreference === "system"} onClick={() => changeTheme("system")}><SystemThemeIcon /><span>{t.system}</span></button><button className={themePreference === "light" ? "active" : ""} aria-pressed={themePreference === "light"} onClick={() => changeTheme("light")}><SunIcon /><span>{t.light}</span></button><button className={themePreference === "dark" ? "active" : ""} aria-pressed={themePreference === "dark"} onClick={() => changeTheme("dark")}><MoonIcon /><span>{t.dark}</span></button></div>
          </section>
          <FeedingIntervalSettings key={scopeId} locale={locale} babies={data.snapshot.babies} activeBaby={activeBaby}
            intervals={data.snapshot.feedingIntervals} shared={remoteEnabled} notificationsConfigured={feedingNotificationsConfigured}
            onSave={data.saveFeedingIntervals} />
          {remoteEnabled && feedingNotificationsConfigured && <FeedingNotificationSetting familyId={scopeId} locale={locale} />}
          <section className="baby-settings">
            <div className="section-heading"><p className="eyebrow">{locale === "ko" ? "아이 프로필" : "赤ちゃんのプロフィール"}</p><button onClick={openBabyEntry}>{t.addBaby}</button></div>
            {data.snapshot.babies.map((baby) => {
              const confirmingDelete = babyDeleteConfirm === baby.id;
              const lastBaby = data.snapshot.babies.length <= 1;
              return <div className="baby-setting-item" key={baby.id}>
                <div className="baby-setting-row">
                  <button className={`baby-setting-main${baby.id === activeBaby.id ? " active" : ""}`} onClick={() => void data.setActiveBaby(baby.id)}><span><strong>{baby.displayName}</strong><small>{babyAgeLabel(baby, locale)}</small></span>{baby.id === activeBaby.id && <CheckIcon />}</button>
                  {role === "owner" && <button className="baby-remove-button" type="button" disabled={lastBaby} title={lastBaby ? (locale === "ko" ? "마지막 아이는 삭제할 수 없어요" : "最後の赤ちゃんは削除できません") : undefined} onClick={() => setBabyDeleteConfirm(confirmingDelete ? null : baby.id)}>{locale === "ko" ? "삭제" : "削除"}</button>}
                </div>
                {canEditPhoto && baby.id === activeBaby.id && <div className="child-photo-controls">
                  <div>
                    <input ref={photoFile} type="file" accept="image/*,.heic,.heif" hidden onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      const selection = photoSelection.current;
                      photoSelection.current = null;
                      if (file && selection?.key === photoKey) setPhotoCrop({ ...selection, file });
                    }} />
                    <button type="button" className="text-action" disabled={photo.busy || photo.revision === null} onClick={() => {
                      if (!photo.revision) return;
                      photoSelection.current = { key: photoKey, revision: photo.revision };
                      photoFile.current?.click();
                    }}>{locale === "ko" ? photo.url ? "사진 변경" : "사진 설정" : photo.url ? "写真を変更" : "写真を設定"}</button>
                    {photo.url && <button type="button" className="text-action" disabled={photo.busy} onClick={() => {
                      const revision = photo.revision;
                      if (!revision) return;
                      void photo.change(null, revision).then(() => {
                        setPhotoResult({ key: photoKey, text: locale === "ko" ? "사진을 지웠어요." : "写真を削除しました。" });
                      }).catch(() => {
                        setPhotoResult({ key: photoKey, text: locale === "ko" ? "사진을 지우지 못했어요." : "写真を削除できませんでした。" });
                      });
                    }}>{locale === "ko" ? "사진 지우기" : "写真を削除"}</button>}
                  </div>
                  <p>{locale === "ko" ? photoFamily ? "이 가족 구성원에게만 보여요." : "이 기기에만 저장돼요." : photoFamily ? "この家族のメンバーにのみ表示されます。" : "この端末にのみ保存されます。"}</p>
                  {photo.revision === null && !photo.busy && <p>{locale === "ko" ? "사진을 관리할 수 없어요. 연결 상태를 확인해 주세요." : "写真を管理できません。接続を確認してください。"}</p>}
                  {photoResult?.key === photoKey && <p role="status">{photoResult.text}</p>}
                </div>}
                {confirmingDelete && <div className="baby-delete-confirm" role="alertdialog" aria-labelledby={`delete-baby-${baby.id}`}>
                  <p id={`delete-baby-${baby.id}`}><strong>{locale === "ko" ? `${baby.displayName}를 삭제할까요?` : `${baby.displayName}を削除しますか？`}</strong><span>{locale === "ko" ? "연결된 기록은 지우지 않고 안전하게 보관해요." : "関連する記録は消さず、安全に保管します。"}</span></p>
                  <div><button type="button" onClick={() => setBabyDeleteConfirm(null)}>{locale === "ko" ? "취소" : "キャンセル"}</button><button className="confirm-delete" type="button" onClick={() => void archiveBaby(baby)}>{locale === "ko" ? "삭제하기" : "削除する"}</button></div>
                </div>}
              </div>;
            })}
          </section>
          <section className="setting-section data-management-setting" aria-labelledby="data-management-title">
            <h2 id="data-management-title">{locale === "ko" ? "데이터 관리" : "データ管理"}</h2>
            <div className="data-management-card">
              <a href="/rescue" className="data-management-row">
                <span className="data-management-copy">
                  <strong>{locale === "ko" ? "이 기기 백업" : "この端末をバックアップ"}</strong>
                  <small>{locale === "ko" ? "기기의 기록을 암호화해 파일로 저장" : "端末の記録を暗号化してファイルに保存"}</small>
                  {lastBackupAt && <small>{backupTimeLabel(lastBackupAt, locale)}</small>}
                </span>
                <ChevronIcon aria-hidden="true" />
              </a>
              <div className="data-management-row">
                <span className="data-management-copy">
                  <strong>{locale === "ko" ? "새 가족에 복원" : "新しい家族に復元"}</strong>
                  <small>{locale === "ko" ? "기록이 없는 새 가족의 시작 화면에서 복원" : "記録のない新しい家族の初期設定から復元"}</small>
                </span>
                <span className="data-management-badge" aria-hidden="true">{locale === "ko" ? "새 가족 전용" : "新しい家族専用"}</span>
              </div>
            </div>
          </section>
          <section className="setting-section development-entry-setting">
            <div className="setting-copy"><strong>{locale === "ko" ? "성장·놀이" : "成長・あそび"}</strong><span>{locale === "ko" ? "현재 시기에 함께 해볼 수 있는 놀이와 안전 안내를 확인해요." : "今の時期に一緒にできるあそびと安全のポイントを確認できます。"}</span></div>
            <button onClick={() => navigate("development")}>{locale === "ko" ? "성장·놀이 보기" : "成長・あそびを見る"}</button>
          </section>
          <OutfitFeedbackSettings key={activeBaby.id} locale={locale} scopeId={scopeId} babyId={activeBaby.id} />
          {attentionCount > 0 && <section className="setting-section data-review-entry-setting">
            <div className="setting-copy"><strong>{locale === "ko" ? `확인 필요한 기록 ${attentionCount}건` : `確認が必要な記録 ${attentionCount}件`}</strong><span>{locale === "ko" ? "어떤 기록과 값이 문제인지 확인하고 바로 수정하거나 삭제해요." : "問題のある記録と値を確認し、その場で修正または削除できます。"}</span></div>
            <button type="button" onClick={() => navigate("issues")}>{locale === "ko" ? "문제 기록 확인하기" : "問題のある記録を確認"}</button>
          </section>}
          {remoteEnabled && <section className="account-settings">
            <div className="setting-copy"><strong>{locale === "ko" ? "가족 계정" : "家族アカウント"}</strong><span>{authEmail} · {role === "owner" ? (locale === "ko" ? "소유자" : "オーナー") : (locale === "ko" ? "부모" : "保護者")}</span></div>
            {role === "owner" && onCreateInvite && <div className="family-invite-panel">
              <div className="setting-copy"><strong>{locale === "ko" ? "두 번째 부모 초대" : "2人目の保護者を招待"}</strong><span>{locale === "ko" ? "아내분의 로그인 이메일을 지정해 1시간 초대코드를 만들어요." : "相手のログインメールを指定して、1時間有効な招待コードを発行します。"}</span></div>
              <form className="family-invite-form" onSubmit={(event) => { event.preventDefault(); void createFamilyInvite(); }}><input type="email" inputMode="email" autoComplete="email" required value={inviteEmail} onChange={(event) => { setInviteEmail(event.target.value); setFamilyInvite(null); setInviteError(""); }} placeholder="partner@example.com" /><button disabled={inviteBusy || !inviteEmail.includes("@")} type="submit">{inviteBusy ? (locale === "ko" ? "만드는 중" : "発行中") : (locale === "ko" ? "코드 만들기" : "コードを発行")}</button></form>
              {inviteError && <p className="invite-error" role="alert">{inviteError}</p>}
              {familyInvite && <div className="invite-result"><span>{familyInvite.invitedEmail}</span><strong>{familyInvite.code.slice(0, 4)}-{familyInvite.code.slice(4)}</strong><small>{locale === "ko" ? "1시간 이내에 아내분이 로그인한 뒤 입력해주세요. 새 코드를 만들면 이 코드는 무효가 돼요." : "1時間以内に相手がログインして入力してください。新しいコードを発行すると、このコードは無効になります。"}</small><button type="button" onClick={() => void copyInviteCode()}>{locale === "ko" ? "코드 복사" : "コードをコピー"}</button></div>}
            </div>}
            <div className={`sync-detail${attentionCount > 0 ? " needs-review" : ""}`}>
              {attentionCount > 0 ? <button className="sync-review-link" type="button" onClick={() => navigate("issues")}><span><strong>{locale === "ko" ? `확인이 필요한 기록 ${attentionCount}건` : `確認が必要な記録 ${attentionCount}件`}</strong><small>{locale === "ko" ? "문제 값과 이유를 보고 수정하거나 삭제할 수 있어요." : "問題の値と理由を確認し、修正または削除できます。"}</small></span><b>{locale === "ko" ? "기록 확인" : "記録を確認"} ›</b></button> : <span>{data.snapshot.pendingCount > 0 ? (locale === "ko" ? `동기화 대기 ${data.snapshot.pendingCount}건` : `同期待ち ${data.snapshot.pendingCount}件`) : (locale === "ko" ? "모든 기록이 서버에 저장됐어요" : "すべての記録がサーバーに保存されました")}</span>}
              <button onClick={requestManualSync}>{locale === "ko" ? "지금 동기화" : "今すぐ同期"}</button>
            </div>
            <dl className="sync-health" aria-label={locale === "ko" ? "동기화 상태 상세" : "同期状態の詳細"}>
              <div><dt>{locale === "ko" ? "최근 성공" : "最終成功"}</dt><dd>{syncTimeLabel(data.snapshot.syncState?.lastSuccessfulSyncAt, locale)}</dd></div>
              <div><dt>{locale === "ko" ? "대기 기록" : "待機中"}</dt><dd>{data.snapshot.pendingCount}</dd></div>
              <div><dt>{locale === "ko" ? "미해결 충돌" : "未解決競合"}</dt><dd>{data.snapshot.conflictCount}</dd></div>
              <div><dt>{locale === "ko" ? "연속 실패" : "連続失敗"}</dt><dd>{data.snapshot.syncState?.consecutiveFailures ?? 0}</dd></div>
              <div><dt>{locale === "ko" ? "확인 필요" : "要確認"}</dt><dd>{attentionCount > 0 ? <button type="button" onClick={() => navigate("issues")}>{attentionCount} ›</button> : 0}</dd></div>
              <div><dt>{locale === "ko" ? "현재 상태" : "現在の状態"}</dt><dd>{data.snapshot.syncState?.status ?? "IDLE"}</dd></div>
            </dl>
            <RevisionHistoryPanel scopeId={scopeId} locale={locale} babies={data.snapshot.babies} onRestore={async (revision) => {
              if (revision.kind === "SLEEP_KIND") await data.setSleepKind(revision.input.eventId, revision.input.sleepKind, true);
              else await data.updateEvent(revision.input);
              showSaved(locale === "ko" ? "선택한 시점의 기록으로 복원했어요" : "選択した時点の記録に戻しました");
            }} />
            <button className={`sign-out-button${logoutConfirm ? " confirm" : ""}`} onClick={() => void signOut()}>{logoutConfirm ? (locale === "ko" ? "기기 데이터 지우고 로그아웃" : "端末データを消去してログアウト") : (locale === "ko" ? "로그아웃" : "ログアウト")}</button>
          </section>}
          <section className="version-footer">
            <button className="release-notes-trigger" type="button" aria-haspopup="dialog" onClick={() => setEntrySheet("release-notes")}>
              <span className="version-identity">
                <strong>BebeStat {appVersion}</strong>
                <span className="version-mode">{remoteEnabled ? t.familyMode : t.localMode}</span>
              </span>
              <span className="release-notes-label">{t.releaseNotes}<ChevronIcon /></span>
            </button>
            {!remoteEnabled && <p>{t.localOnly}</p>}
          </section>
        </div>
      )}

      {view !== "timer" && view !== "development" && view !== "issues" && <nav className="bottom-nav" aria-label={locale === "ko" ? "주 메뉴" : "メインメニュー"}>
        <button className={view === "home" ? "active" : ""} aria-current={view === "home" ? "page" : undefined} onClick={() => navigate("home")}><HomeIcon /><span>{t.home}</span></button>
        <button className={view === "timeline" ? "active" : ""} aria-current={view === "timeline" ? "page" : undefined} onClick={() => navigate("timeline")}><TimelineIcon /><span>{t.records}</span></button>
        <button className="nav-record" onClick={() => setEntrySheet("other")}><RecordIcon /><span>{t.record}</span></button>
        <button className={view === "analysis" ? "active" : ""} aria-current={view === "analysis" ? "page" : undefined} onClick={() => navigate("analysis")}><AnalysisIcon /><span>{t.analysis}</span></button>
        <button className={view === "settings" ? "active" : ""} aria-current={view === "settings" ? "page" : undefined} onClick={() => navigate("settings")}><SettingsIcon /><span>{t.more}</span></button>
      </nav>}

      {entrySheet === "bottle" && bottleOwner?.scopeId === scopeId && <BottleEntrySheet locale={locale} profileChanged={bottleOwner.babyId !== activeBaby.id} onSave={saveBottle} onClose={closeBottleEntry} />}
      {openPhotoCrop && <ChildPhotoSheet key={photoKey}
        file={openPhotoCrop.file} name={activeBaby.displayName} locale={locale} linked={Boolean(photoFamily)}
        onClose={() => setPhotoCrop(null)} onSave={async (blob) => {
          await photo.change(blob, openPhotoCrop.revision);
          setPhotoResult({ key: photoKey, text: locale === "ko" ? "사진을 저장했어요." : "写真を保存しました。" });
        }} />}
      {openPhotoPreview && photo.url && <ChildPhotoViewerModal key={`${photoKey}:${photo.url}`}
        url={photo.url} name={activeBaby.displayName} ageLabel={babyAgeLabel(activeBaby, locale)} locale={locale}
        onClose={() => setPhotoPreview(null)} />}
      {(entrySheet === "breast" || entrySheet === "baby") && <EntrySheetView type={entrySheet} locale={locale} onStartTimer={(side) => void startTimer(side)} babyName={babyName} setBabyName={setBabyName} birthDate={birthDate} setBirthDate={setBirthDate} birthTime={birthTime} setBirthTime={setBirthTime} onCreateBaby={() => void createBaby()} onClose={() => setEntrySheet(null)} />}
      {isExtraEventType(entrySheet) && <ExtraRecordSheet key={`${activeBaby.id}:${entrySheet}`}
        locale={locale} baby={activeBaby} kind={entrySheet}
        supplementHistory={entrySheet === "SUPPLEMENT" ? { events: babyEvents, blockedIds: data.snapshot.blockedExtraEventIds, now: tick } : undefined}
        presets={(entrySheet === "SOLID_FOOD" ? data.snapshot.solidFoodPresets : data.snapshot.supplementPresets) ?? []} blockedPresetIds={data.snapshot.blockedPresetIds ?? []}
        onClose={() => setEntrySheet(null)} onPreset={data.saveSupplementPreset}
        onSave={async (extra, at, presetId, note) => {
          await data.recordExtra(activeBaby.id, at, extra, presetId, note);
          setEntrySheet(null);
          showSimpleSaved(locale === "ko" ? "기록했어요" : "記録しました");
        }} />}
      {entrySheet === "other" && <OtherRecordSheet locale={locale} baby={activeBaby} onClose={() => setEntrySheet(null)} onMeasurement={async (input) => { await data.recordMeasurement(input); showSimpleSaved(locale === "ko" ? "측정값을 기록했어요" : "測定値を記録しました"); }} onObservation={async (input) => { await data.recordObservation(input); showSimpleSaved(locale === "ko" ? "특이사항을 기록했어요" : "特記事項を記録しました"); }} />}
      {entrySheet === "release-notes" && <ReleaseNotesSheet locale={locale} onClose={() => setEntrySheet(null)} />}
      {currentOutfitProposal && <OutfitProposalSheet proposal={currentOutfitProposal} locale={locale} onClose={() => {
        setOutfitProposal(null);
        currentOutfitProposal.restoreFocus();
      }} />}

      {editingId && (() => {
        const recent = data.snapshot.events.find((item) => item.id === editingId);
        const event = recent ?? timelineSnapshot.events.find((item) => item.id === editingId);
        if (!event) return null;
        const closeSaved = () => { setEditingId(null); showSimpleSaved(locale === "ko" ? "기록을 수정했어요" : "記録を更新しました"); };
        const common = {
          onClose: () => setEditingId(null),
          onSave: async (input: Parameters<typeof data.updateEvent>[0]) => { await data.updateEvent(input); closeSaved(); },
          onDelete: async (eventId: string) => {
            await data.deleteEvent(eventId);
            setEditingId(null);
            showSaved(locale === "ko" ? "기록을 삭제했어요" : "記録を削除しました", t.undone, () => { void data.restoreEvent(eventId); setSnackbar(null); });
          },
        };
        if (isExtraEventType(event.eventType)) {
          const baby = data.snapshot.babies.find((item) => item.id === event.babyId);
          return baby && <ExtraRecordSheet key={event.id} locale={locale} kind={event.eventType} baby={baby} record={event}
            presets={(event.eventType === "SOLID_FOOD" ? data.snapshot.solidFoodPresets : data.snapshot.supplementPresets) ?? []} blockedPresetIds={data.snapshot.blockedPresetIds ?? []}
            onClose={common.onClose} onPreset={data.saveSupplementPreset} onDelete={() => common.onDelete(event.id)}
            onSave={(extra, occurredAt, extraPresetId, note) => common.onSave({ eventId: event.id, babyId: event.babyId, occurredAt, note, extra, extraPresetId })} />;
        }
        return event.eventType === "FEEDING" || event.eventType === "DIAPER"
          ? <EditRecordSheet event={event} babies={data.snapshot.babies} locale={locale} maps={recent ? maps : timelineMaps} {...common} />
          : <V02EditSheet key={event.id} event={event} babies={data.snapshot.babies} locale={locale}
            snapshot={recent ? data.snapshot : timelineSnapshot} allowSleepKind={view === "timeline"}
            onSetSleepKind={async (kind) => { await data.setSleepKind(event.id, kind); closeSaved(); }} {...common} />;
      })()}

      {snackbar && <div className="snackbar">
        <span role="status"><CheckIcon />{snackbar.message}</span>
        {snackbar.action && snackbar.onAction && <button onClick={snackbar.onAction}>{snackbar.action}</button>}
      </div>}
    </AppShell>
  );
}

function AppShell({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  return (
    <main className="prototype-root" data-theme={theme}>
      <aside className="brand-rail" aria-label="BebeStat"><div className="brand-lockup"><Image src={appIcon} unoptimized alt="" width="64" height="64" preload /><strong>BebeStat</strong></div><div className="brand-statement"><p>Quiet care,<br />one record at a time.</p><span>하루의 작은 기록이<br />안심이 되도록.</span></div><div className="prototype-key"><span><i className="key-dot key-primary" />한 손 기록</span><span><i className="key-dot key-sun" />기기 우선 저장</span><span><i className="key-dot key-ink" />야간 집중</span></div></aside>
      <section className="app-frame" aria-label="BebeStat 앱">{children}</section>
    </main>
  );
}

function Onboarding({ locale, scopeId, canRestore, babyName, setBabyName, birthDate, setBirthDate, birthTime, setBirthTime, onSubmit, onRestored, onLocale }: { locale: Locale; scopeId: string; canRestore: boolean; babyName: string; setBabyName: (value: string) => void; birthDate: string; setBirthDate: (value: string) => void; birthTime: string; setBirthTime: (value: string) => void; onSubmit: () => Promise<void>; onRestored: (result: RestoreLocalBackupResult) => void; onLocale: (locale: Locale) => void }) {
  const [maxBirthDate] = useState(() => localDateKey(new Date()));
  return (
    <div className="onboarding-screen">
      <div className="onboarding-brand"><Image src={appIcon} unoptimized alt="" width="56" height="56" preload /><span>BebeStat</span></div>
      <div className="onboarding-copy"><p>{locale === "ko" ? "첫 기록을 준비해요" : "最初の記録を準備します"}</p><h1>{locale === "ko" ? "아이를 등록해주세요" : "赤ちゃんを登録してください"}</h1><span>{locale === "ko" ? "출생일만 필수예요. 이름과 시각은 나중에도 바꿀 수 있어요." : "生年月日のみ必須です。名前と時刻は後から変更できます。"}</span></div>
      <form className="onboarding-form" onSubmit={(event) => { event.preventDefault(); void onSubmit(); }}>
        <label><span>{locale === "ko" ? "표시 이름" : "表示名"}</span><input value={babyName} placeholder={locale === "ko" ? "아기 1" : "赤ちゃん 1"} onChange={(event) => setBabyName(event.target.value)} /></label>
        <label><span>{locale === "ko" ? "출생일 · 필수" : "生年月日・必須"}</span><input required type="date" max={maxBirthDate} value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label>
        <label><span>{locale === "ko" ? "출생 시각 · 선택" : "出生時刻・任意"}</span><input type="time" value={birthTime} onChange={(event) => setBirthTime(event.target.value)} /></label>
        <button className="onboarding-submit" disabled={!birthDate}>{locale === "ko" ? "기록 시작하기" : "記録を始める"}</button>
      </form>
      {scopeId !== LOCAL_SCOPE_ID && canRestore && <BackupRestorePanel locale={locale} scopeId={scopeId} onRestored={onRestored} />}
      <div className="onboarding-language"><button className={locale === "ko" ? "active" : ""} onClick={() => onLocale("ko")}>한국어</button><button className={locale === "ja" ? "active" : ""} onClick={() => onLocale("ja")}>日本語</button></div>
    </div>
  );
}

function EmptyRecords({ locale }: { locale: Locale }) {
  return <div className="empty-records"><ClockIcon /><strong>{copy[locale].noRecords}</strong><span>{copy[locale].noRecordsHelp}</span></div>;
}


function groupTimelineEvents(events: CareEvent[], now: number, locale: Locale) {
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

function timelineCutoffForDays(now: number, days: number) {
  return tokyoDayStart(now) - Math.max(0, days - 1) * TOKYO_DAY_MS;
}

function RecordList({ events, locale, maps, familyRecorders, localOnly, expandedRecord, setExpandedRecord, onEdit, now, detailed = false }: { events: CareEvent[]; locale: Locale; maps: ReturnType<typeof eventMaps>; familyRecorders: FamilyRecorder[]; localOnly: boolean; expandedRecord: string | null; setExpandedRecord: (id: string | null) => void; onEdit: (id: string) => void; now: number; detailed?: boolean }) {
  const t = copy[locale];
  const napNumbers = detailed ? timelineNapNumbers(events) : undefined;
  return (
    <div className="record-list">
      {events.map((event) => {
        const display = recordCopy(event, locale, maps, now);
        const isExpanded = expandedRecord === event.id;
        const { occurredAt } = event;
        const legacyRange = event.endedAt == null && display.kind === "observation" && display.recordingIncomplete
          ? recordingIncompleteEventRange(event) : null;
        const startedAt = legacyRange ? new Date(legacyRange.start).toISOString() : occurredAt;
        const endedAt = legacyRange ? occurredAt : event.endedAt;
        const summaryTime = formatClock(occurredAt, locale);
        const startTime = legacyRange ? `${timelineDateLabel(startedAt, now, locale)} ${formatClock(startedAt, locale)}` : summaryTime;
        const isInterval = endedAt != null || display.kind === "sleep" || maps.feeding.get(event.id)?.method === "BREAST";
        let endTime: string = t.inProgress;
        if (endedAt != null) {
          endTime = t.timeUnavailable;
          if (Date.parse(endedAt) >= Date.parse(startedAt)) {
            const endDate = localDateKey(endedAt) === localDateKey(startedAt) ? "" : `${timelineDateLabel(endedAt, now, locale)} `;
            endTime = `${endDate}${formatClock(endedAt, locale)}`;
          }
        }
        return (
          <article className={`record-row record-${display.kind}`} data-diaper={display.diaperTone} key={event.id}>
            <button className="record-summary" aria-expanded={isExpanded} onClick={() => setExpandedRecord(isExpanded ? null : event.id)}><span className="record-mark">{display.kind === "breast" ? <ClockIcon /> : display.kind === "bottle" ? <BottleIcon /> : display.kind === "diaper" ? <DiaperIcon /> : display.kind === "sleep" ? <MoonIcon /> : display.extraKind ? <ExtraRecordIcon kind={display.extraKind} /> : <PlusIcon />}</span><time dateTime={occurredAt}>{summaryTime}</time><span className="record-copy"><strong>{display.title}{napNumbers?.get(event.id)}</strong><small>{display.detail}</small></span><ChevronIcon className={isExpanded ? "turned" : ""} /></button>
            <div className="record-expansion" data-open={isExpanded} inert={!isExpanded}>
              <div>
                <dl>
                  <div><dt>{isInterval ? t.startedAt : t.occurredAt}</dt><dd>{startTime}</dd></div>
                  {isInterval && <div><dt>{t.endedAt}</dt><dd>{endTime}</dd></div>}
                  <div><dt>{t.recordedBy}</dt><dd>{familyRecorderLabel(event.createdBy, familyRecorders, locale, localOnly)}</dd></div>
                  {event.eventType === "SOLID_FOOD" && event.note && <div className="solid-food-note">
                    <dt>{locale === "ko" ? "메모" : "メモ"}</dt><dd>{event.note}</dd>
                  </div>}
                </dl>
                {detailed && <button className="text-action" onClick={() => onEdit(event.id)}>{t.edit}</button>}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function ReleaseNotesSheet({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  const t = copy[locale];
  return (
    <div className="entry-backdrop" onMouseDown={onClose}>
      <section className="entry-sheet release-notes-sheet" role="dialog" aria-modal="true" aria-labelledby="release-notes-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <h2 id="release-notes-title">{t.releaseNotes}</h2>
          <button className="entry-close" type="button" onClick={onClose}>{t.close}</button>
        </header>
        <div className="release-notes-list" tabIndex={0}>
          {releaseNotes.map(({ version, changes }) => (
            <section key={version}>
              <h3>v{version}</h3>
              <ul>{changes.map((change) => <li key={change.ko}>{change[locale]}</li>)}</ul>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}

function EntrySheetView({ type, locale, onStartTimer, babyName, setBabyName, birthDate, setBirthDate, birthTime, setBirthTime, onCreateBaby, onClose }: { type: "breast" | "baby"; locale: Locale; onStartTimer: (side: "LEFT" | "RIGHT") => void; babyName: string; setBabyName: (value: string) => void; birthDate: string; setBirthDate: (value: string) => void; birthTime: string; setBirthTime: (value: string) => void; onCreateBaby: () => void; onClose: () => void }) {
  const t = copy[locale];
  const [maxBirthDate] = useState(() => localDateKey(new Date()));
  const title = type === "breast" ? t.breastSideTitle : t.addBaby;
  return (
    <div className="entry-backdrop" onMouseDown={onClose}><section className="entry-sheet" role="dialog" aria-modal="true" aria-labelledby="entry-sheet-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}><span className="entry-sheet-handle" aria-hidden="true" /><button className="entry-close" onClick={onClose}>{t.close}</button>
      {type === "breast" && <><div className="entry-heading"><span className="entry-icon"><ClockIcon /></span><div><h2 id="entry-sheet-title">{title}</h2><p>{t.breastSideHelp}</p></div></div><div className="side-start-grid"><button autoFocus onClick={() => onStartTimer("LEFT")}><span>{t.left}</span><strong>{t.startLeft}</strong></button><button onClick={() => onStartTimer("RIGHT")}><span>{t.right}</span><strong>{t.startRight}</strong></button></div></>}
      {type === "baby" && <><div className="entry-heading"><span className="entry-icon"><PlusIcon /></span><div><h2 id="entry-sheet-title">{title}</h2><p>{locale === "ko" ? "출생일만 필수로 입력하면 바로 기록할 수 있어요." : "生年月日のみ入力すれば、すぐに記録できます。"}</p></div></div><div className="sheet-form"><label><span>{locale === "ko" ? "표시 이름" : "表示名"}</span><input autoFocus value={babyName} onChange={(event) => setBabyName(event.target.value)} /></label><label><span>{locale === "ko" ? "출생일 · 필수" : "生年月日・必須"}</span><input type="date" required max={maxBirthDate} value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label><label><span>{locale === "ko" ? "출생 시각 · 선택" : "出生時刻・任意"}</span><input type="time" value={birthTime} onChange={(event) => setBirthTime(event.target.value)} /></label></div><button className="entry-submit" disabled={!birthDate} onClick={onCreateBaby}>{locale === "ko" ? "아이 추가하기" : "赤ちゃんを追加"}</button></>}
    </section></div>
  );
}

type BottleDraft = { milkType: MilkType; amount: string; unknown: boolean; minutes: string; seconds: string };

const bottleDraftCopy = {
  ko: {
    confirm: "입력을 그만둘까요?", confirmDetail: "아직 저장하지 않았어요. 닫으면 입력한 젖병 수유 내용이 사라져요.",
    discard: "입력 버리기", resume: "계속 입력", pending: "기록 중…",
    profileChanged: "선택한 아이가 바뀌었어요. 다른 탭에서 원래 아이로 돌아오면 저장할 수 있어요.",
    failed: "저장하지 못했어요. 입력한 내용을 확인하고 다시 시도해 주세요.",
  },
  ja: {
    confirm: "入力をやめますか？", confirmDetail: "まだ保存していません。閉じると、入力した哺乳びん授乳の内容が消えます。",
    discard: "入力を破棄", resume: "入力を続ける", pending: "記録中…",
    profileChanged: "選択中の赤ちゃんが変わりました。別のタブで元の赤ちゃんに戻すと保存できます。",
    failed: "保存できませんでした。入力内容を確認し、もう一度お試しください。",
  },
} as const;

function BottleEntrySheet({ locale, profileChanged, onClose, onSave }: {
  locale: Locale; profileChanged: boolean; onClose: () => void; onSave: (input: BottleDraft) => Promise<void>;
}) {
  const t = copy[locale];
  const c = bottleDraftCopy[locale];
  const [milkType, setMilkType] = useState<MilkType | null>(null);
  const [amount, setAmount] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [minutes, setMinutes] = useState("");
  const [seconds, setSeconds] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const draftAlert = useRef<HTMLParagraphElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const restore = useRef<{ control: HTMLElement | null; scroll: number }>(null);
  const lastControl = useRef<HTMLElement | null>(null);
  const inFlight = useRef(false);
  const dirty = milkType !== null || amount !== "" || unknown || minutes !== "" || seconds !== "";
  const canSave = !profileChanged && milkType !== null && bottleDurationFromParts(minutes, seconds).valid
    && (unknown || (amount !== "" && Number.isFinite(Number(amount)) && Number(amount) >= 0));

  useEffect(() => {
    if (confirm) {
      keepEditing.current?.focus();
      return;
    }
    if (restore.current && sheet.current) {
      const { control, scroll } = restore.current;
      restore.current = null;
      (control?.isConnected ? control : firstChoice.current)?.focus({ preventScroll: true });
      sheet.current.scrollTop = scroll;
    }
  }, [confirm]);

  function discard() {
    if (inFlight.current) return;
    onClose();
  }

  function requestClose() {
    if (inFlight.current) return;
    if (confirm) { setConfirm(false); return; }
    if (!dirty) { discard(); return; }
    restore.current = { control: lastControl.current, scroll: sheet.current?.scrollTop ?? 0 };
    setConfirm(true);
  }

  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.isComposing) return;
    event.preventDefault();
    requestClose();
  });

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => onEscape(event);
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  useEffect(() => {
    if (failed && !busy) (saveButton.current?.disabled ? draftAlert.current : saveButton.current)?.focus();
  }, [failed, busy]);

  async function submit() {
    if (inFlight.current || confirm || !canSave || milkType === null) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await onSave({ milkType, amount, unknown, minutes, seconds });
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div className="entry-backdrop">
    <button className="bottle-entry-dismiss-layer" type="button" tabIndex={-1} aria-hidden="true"
      onMouseDown={(event) => event.preventDefault()} onClick={requestClose} />
    <section ref={sheet} className={confirm ? "entry-sheet bottle-create-sheet bottle-discard-sheet" : "entry-sheet bottle-create-sheet"} role="dialog" aria-modal="true"
      aria-labelledby={confirm ? "bottle-discard-title" : "entry-sheet-title"} aria-describedby={confirm ? "bottle-discard-detail" : undefined}
      aria-busy={busy || undefined} tabIndex={-1}>
      <div hidden={confirm}>
        <span className="entry-sheet-handle" aria-hidden="true" />
        <button className="entry-close" type="button" disabled={busy} onClick={requestClose}>{t.close}</button>
        <div className="entry-heading"><span className="entry-icon"><BottleIcon /></span><div><h2 id="entry-sheet-title">{t.bottleTitle}</h2><p>{t.bottleHelp}</p></div></div>
        <fieldset className="bottle-entry-controls" disabled={busy} onFocus={(event) => { if (event.target instanceof HTMLElement) lastControl.current = event.target; }}>
          <fieldset className="milk-type-choice"><legend>{t.milkType}</legend><div>
            <button type="button" ref={firstChoice} autoFocus className={milkType === "FORMULA" ? "active" : ""} aria-pressed={milkType === "FORMULA"} onClick={() => setMilkType("FORMULA")}>{t.formula}</button>
            <button type="button" className={milkType === "EXPRESSED_BREAST_MILK" ? "active" : ""} aria-pressed={milkType === "EXPRESSED_BREAST_MILK"} onClick={() => setMilkType("EXPRESSED_BREAST_MILK")}>{t.expressedMilk}</button>
          </div></fieldset>
          <fieldset className="amount-choice"><legend>{t.quickAmount}</legend><div className="amount-chips">
            {[40, 80, 100, 120].map((ml) => <button type="button" key={ml} className={!unknown && amount === String(ml) ? "active" : ""} aria-pressed={!unknown && amount === String(ml)} onClick={() => { setAmount(String(ml)); setUnknown(false); }}>{ml}<span>ml</span></button>)}
          </div></fieldset>
          <label className="amount-field"><span>{t.amountLabel}</span><span className="amount-input-wrap">
            <input type="number" inputMode="decimal" min="0" step="1" aria-label={t.amountLabel} value={unknown ? "" : amount} disabled={unknown} placeholder="0" onChange={(event) => { setAmount(event.target.value); setUnknown(false); }} /><b>ml</b>
          </span></label>
          <button className={unknown ? "unknown-amount active" : "unknown-amount"} type="button" aria-pressed={unknown} onClick={() => { setUnknown(!unknown); setAmount(""); }}><span>{unknown && <CheckIcon />}</span>{t.amountUnknown}</button>
          <BottleDurationFields compact locale={locale} minutes={minutes} setMinutes={setMinutes} seconds={seconds} setSeconds={setSeconds} />
        </fieldset>
        {(profileChanged || failed) && <p ref={draftAlert} className="bottle-draft-alert" role="alert" tabIndex={-1}>{profileChanged ? c.profileChanged : c.failed}</p>}
        <button ref={saveButton} className="entry-submit" type="button" disabled={!canSave || busy} onClick={() => void submit()}>{busy ? c.pending : t.saveBottle}</button>
      </div>
      {confirm && <div className="bottle-discard-content">
        <h2 id="bottle-discard-title">{c.confirm}</h2><p id="bottle-discard-detail">{c.confirmDetail}</p>
        <div className="bottle-discard-actions">
          <button type="button" onClick={discard}>{c.discard}</button>
          <button type="button" ref={keepEditing} onClick={() => setConfirm(false)}>{c.resume}</button>
        </div>
      </div>}
    </section>
  </div>;
}


function BottleDurationFields({ locale, minutes, setMinutes, seconds, setSeconds, compact = false }: { locale: Locale; minutes: string; setMinutes: (value: string) => void; seconds: string; setSeconds: (value: string) => void; compact?: boolean }) {
  const t = copy[locale];
  const parsed = bottleDurationFromParts(minutes, seconds);
  const hasValue = minutes !== "" || seconds !== "";
  return <fieldset className="bottle-duration-fields">
    <legend>{t.bottleDuration}</legend>
    <div>
      <label>{!compact && <span>{t.minutes}</span>}<span className="duration-input-wrap"><input aria-label={locale === "ko" ? "젖병 수유 시간 분" : "哺乳びん授乳時間 分"} type="number" inputMode="numeric" min="0" max={MAX_BOTTLE_FEEDING_DURATION_SECONDS / 60} step="1" placeholder="0" value={minutes} onChange={(event) => setMinutes(event.target.value)} /><b>{t.minutes}</b></span></label>
      <label>{!compact && <span>{t.seconds}</span>}<span className="duration-input-wrap"><input aria-label={locale === "ko" ? "젖병 수유 시간 초" : "哺乳びん授乳時間 秒"} type="number" inputMode="numeric" min="0" max="59" step="1" placeholder="0" value={seconds} onChange={(event) => setSeconds(event.target.value)} /><b>{t.seconds}</b></span></label>
    </div>
    {hasValue && !parsed.valid && <small role="alert">{locale === "ko" ? "1초 이상 6시간 이내로 입력해주세요. 초는 0~59까지예요." : "1秒以上6時間以内で入力してください。秒は0〜59です。"}</small>}
  </fieldset>;
}

function EditRecordSheet({ event, babies, locale, maps, onClose, onSave, onDelete }: { event: CareEvent | null; babies: Baby[]; locale: Locale; maps: ReturnType<typeof eventMaps>; onClose: () => void; onSave: (input: Parameters<ReturnType<typeof useCareData>["updateEvent"]>[0]) => Promise<void>; onDelete: (eventId: string) => Promise<void> }) {
  const feeding = event ? maps.feeding.get(event.id) : undefined;
  const diaper = event ? maps.diapers.get(event.id) : undefined;
  const storedBreastSegments = event ? maps.segments.get(event.id) ?? [] : [];
  const [babyId, setBabyId] = useState(event?.babyId ?? "");
  const [occurredAt, setOccurredAt] = useState(event ? toDateTimeLocal(event.occurredAt) : "");
  const [note, setNote] = useState(event?.note ?? "");
  const [amountKnown, setAmountKnown] = useState(feeding?.amountKnown ?? true);
  const [milkType, setMilkType] = useState<MilkType>(feeding?.milkType ?? "FORMULA");
  const [consumedMl, setConsumedMl] = useState(feeding?.consumedMl?.toString() ?? "");
  const [offeredMl, setOfferedMl] = useState(feeding?.offeredMl?.toString() ?? "");
  const initialBottleDuration = bottleDurationParts(feeding?.durationSeconds);
  const [bottleMinutes, setBottleMinutes] = useState(initialBottleDuration.minutes);
  const [bottleSeconds, setBottleSeconds] = useState(initialBottleDuration.seconds);
  const [hasUrine, setHasUrine] = useState(diaper?.hasUrine ?? false);
  const [hasStool, setHasStool] = useState(diaper?.hasStool ?? false);
  const [urineAmount, setUrineAmount] = useState<DiaperAmount | "">(diaper?.urineAmount ?? "");
  const [stoolAmount, setStoolAmount] = useState<DiaperAmount | "">(diaper?.stoolAmount ?? "");
  const [stoolColor, setStoolColor] = useState<StoolColor | "">(diaper?.stoolColor ?? "");
  const [stoolConsistency, setStoolConsistency] = useState<StoolConsistency | "">(diaper?.stoolConsistency ?? "");
  const [breastSegments, setBreastSegments] = useState<BreastSegmentDraft[]>(() => storedBreastSegments.map((segment) => {
    const duration = segmentSeconds(segment);
    return { id: segment.id, side: segment.side, minutes: String(Math.floor(duration / 60)), seconds: String(duration % 60) };
  }));
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [moveConfirmed, setMoveConfirmed] = useState(false);
  const [error, setError] = useState("");
  if (!event) return null;
  const isBottle = feeding?.method === "BOTTLE";
  const isBreast = feeding?.method === "BREAST";
  const isActiveBreast = isBreast && event.endedAt === null;

  function updateBreastSegment(id: string, patch: Partial<BreastSegmentDraft>) {
    setBreastSegments((segments) => segments.map((segment) => segment.id === id ? { ...segment, ...patch } : segment));
  }

  function addBreastSegment() {
    const previousSide = breastSegments.at(-1)?.side ?? "RIGHT";
    setBreastSegments((segments) => [...segments, { id: crypto.randomUUID(), side: previousSide === "LEFT" ? "RIGHT" : "LEFT", minutes: "0", seconds: "0" }]);
  }

  async function save() {
    const iso = fromDateTimeLocal(occurredAt);
    if (new Date(iso).getTime() > Date.now() + 300_000) { setError(locale === "ko" ? "현재보다 5분 넘게 미래인 시각은 저장할 수 없어요." : "現在より5分以上先の時刻は保存できません。"); return; }
    if (babyId !== event!.babyId && !moveConfirmed) { setMoveConfirmed(true); setError(locale === "ko" ? "다른 아이의 기록으로 옮길까요? 저장을 한 번 더 눌러 확인해주세요." : "別の赤ちゃんの記録に移しますか？もう一度保存してください。"); return; }
    if (event!.eventType === "DIAPER" && !hasUrine && !hasStool) { setError(locale === "ko" ? "소변이나 대변 중 하나는 선택해야 해요." : "おしっこかうんちのどちらかを選択してください。"); return; }
    if (isBottle && amountKnown && (consumedMl === "" || Number(consumedMl) < 0)) { setError(locale === "ko" ? "먹은 양을 입력해주세요." : "飲んだ量を入力してください。"); return; }
    const bottleDuration = bottleDurationFromParts(bottleMinutes, bottleSeconds);
    if (isBottle && !bottleDuration.valid) { setError(locale === "ko" ? "걸린 시간은 1초 이상 6시간 이내로 입력해주세요." : "かかった時間は1秒以上6時間以内で入力してください。"); return; }
    const parsedBreastSegments = breastSegments.map((segment) => ({
      side: segment.side,
      minutes: Number(segment.minutes),
      seconds: Number(segment.seconds),
    }));
    if (isBreast && !isActiveBreast && (parsedBreastSegments.length === 0 || parsedBreastSegments.some((segment) => !Number.isInteger(segment.minutes) || !Number.isInteger(segment.seconds) || segment.minutes < 0 || segment.seconds < 0 || segment.seconds > 59 || segment.minutes * 60 + segment.seconds < 1))) {
      setError(locale === "ko" ? "각 수유 구간은 1초 이상이며 초는 0~59 사이여야 해요." : "各授乳区間は1秒以上、秒は0〜59で入力してください。");
      return;
    }
    await onSave({ eventId: event!.id, babyId, occurredAt: iso, note: note.trim() || null, breast: isBreast && !isActiveBreast ? { segments: parsedBreastSegments.map((segment) => ({ side: segment.side, durationSeconds: segment.minutes * 60 + segment.seconds })) } : undefined, bottle: isBottle ? { consumedMl: amountKnown ? Number(consumedMl) : null, amountKnown, offeredMl: offeredMl === "" ? null : Number(offeredMl), milkType, durationSeconds: bottleDuration.value } : undefined, diaper: event!.eventType === "DIAPER" ? { hasUrine, hasStool, urineAmount: urineAmount || null, stoolAmount: stoolAmount || null, stoolColor: stoolColor || null, stoolConsistency: stoolConsistency || null } : undefined });
  }

  return (
    <div className="entry-backdrop" onMouseDown={onClose}><section className="entry-sheet edit-sheet" role="dialog" aria-modal="true" aria-labelledby="edit-title" tabIndex={-1} onMouseDown={(interaction) => interaction.stopPropagation()}><span className="entry-sheet-handle" aria-hidden="true" /><button className="entry-close" onClick={onClose}>{copy[locale].close}</button><div className="entry-heading"><span className="entry-icon">{event.eventType === "DIAPER" ? <DiaperIcon /> : isBottle ? <BottleIcon /> : <ClockIcon />}</span><div><h2 id="edit-title">{copy[locale].edit}</h2><p>{recordCopy(event, locale, maps).detail}</p></div></div>
      <div className="edit-form">
        <label><span>{locale === "ko" ? "아이" : "赤ちゃん"}</span><select value={babyId} onChange={(change) => { setBabyId(change.target.value); setMoveConfirmed(false); }}>{babies.map((baby) => <option key={baby.id} value={baby.id}>{baby.displayName}</option>)}</select></label>
        <DateTimeLocalField label={copy[locale].occurredAt} value={occurredAt} onChange={setOccurredAt} />
        {isBreast && !isActiveBreast && (
          <section className="breast-segment-editor" aria-labelledby="breast-segment-title">
            <div className="segment-editor-heading">
              <div><strong id="breast-segment-title">{locale === "ko" ? "수유 구간" : "授乳区間"}</strong><span>{locale === "ko" ? "시작을 늦게 눌렀다면 시각과 구간 시간을 함께 고쳐주세요. 일시정지 간격은 유지돼요." : "開始が遅れた場合は、時刻と区間時間を一緒に修正してください。一時停止の間隔は維持されます。"}</span></div>
              <button type="button" onClick={addBreastSegment}>{locale === "ko" ? "구간 추가" : "区間を追加"}</button>
            </div>
            <div className="segment-edit-list">
              {breastSegments.map((segment, index) => (
                <div className="segment-edit-row" key={segment.id}>
                  <div className="segment-edit-index"><strong>{locale === "ko" ? `구간 ${index + 1}` : `区間 ${index + 1}`}</strong>{breastSegments.length > 1 && <button type="button" onClick={() => setBreastSegments((segments) => segments.filter((item) => item.id !== segment.id))}>{locale === "ko" ? "삭제" : "削除"}</button>}</div>
                  <div className="segment-edit-controls">
                    <label><span>{locale === "ko" ? "방향" : "側"}</span><select aria-label={locale === "ko" ? `${index + 1}번째 구간 방향` : `${index + 1}番目の区間の側`} value={segment.side} onChange={(change) => updateBreastSegment(segment.id, { side: change.target.value as "LEFT" | "RIGHT" })}><option value="LEFT">{copy[locale].left}</option><option value="RIGHT">{copy[locale].right}</option></select></label>
                    <label><span>{locale === "ko" ? "분" : "分"}</span><input aria-label={locale === "ko" ? `${index + 1}번째 구간 분` : `${index + 1}番目の区間の分`} type="number" min="0" step="1" inputMode="numeric" value={segment.minutes} onChange={(change) => updateBreastSegment(segment.id, { minutes: change.target.value })} /></label>
                    <label><span>{locale === "ko" ? "초" : "秒"}</span><input aria-label={locale === "ko" ? `${index + 1}번째 구간 초` : `${index + 1}番目の区間の秒`} type="number" min="0" max="59" step="1" inputMode="numeric" value={segment.seconds} onChange={(change) => updateBreastSegment(segment.id, { seconds: change.target.value })} /></label>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {isActiveBreast && <p className="form-guidance">{locale === "ko" ? "진행 중인 수유는 종료한 뒤 구간 시간을 수정할 수 있어요." : "進行中の授乳は、終了後に区間時間を編集できます。"}</p>}
        {isBottle && <><fieldset className="milk-type-choice"><legend>{copy[locale].milkType}</legend><div><button type="button" className={milkType === "FORMULA" ? "active" : ""} aria-pressed={milkType === "FORMULA"} onClick={() => setMilkType("FORMULA")}>{copy[locale].formula}</button><button type="button" className={milkType === "EXPRESSED_BREAST_MILK" ? "active" : ""} aria-pressed={milkType === "EXPRESSED_BREAST_MILK"} onClick={() => setMilkType("EXPRESSED_BREAST_MILK")}>{copy[locale].expressedMilk}</button></div></fieldset><label><span>{locale === "ko" ? "실제 섭취량" : "実際の摂取量"}</span><span className="amount-input-wrap"><input type="number" min="0" step="1" disabled={!amountKnown} value={amountKnown ? consumedMl : ""} onChange={(change) => setConsumedMl(change.target.value)} /><b>ml</b></span></label><button className={`unknown-amount${!amountKnown ? " active" : ""}`} onClick={() => setAmountKnown(!amountKnown)}><span>{!amountKnown && <CheckIcon />}</span>{copy[locale].amountUnknown}</button><label><span>{locale === "ko" ? "준비한 양 · 선택" : "用意した量・任意"}</span><span className="amount-input-wrap"><input type="number" min="0" step="1" value={offeredMl} onChange={(change) => setOfferedMl(change.target.value)} /><b>ml</b></span></label><BottleDurationFields locale={locale} minutes={bottleMinutes} setMinutes={setBottleMinutes} seconds={bottleSeconds} setSeconds={setBottleSeconds} /></>}
        {event.eventType === "DIAPER" && <><div className="check-grid"><button className={hasUrine ? "active" : ""} onClick={() => setHasUrine(!hasUrine)}><span>{hasUrine && <CheckIcon />}</span>{copy[locale].urine}</button><button className={hasStool ? "active" : ""} onClick={() => setHasStool(!hasStool)}><span>{hasStool && <CheckIcon />}</span>{copy[locale].stool}</button></div>{hasUrine && <label><span>{locale === "ko" ? "소변 양" : "おしっこの量"}</span><select value={urineAmount} onChange={(change) => setUrineAmount(change.target.value as DiaperAmount | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(amountLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label>}{hasStool && <><label><span>{locale === "ko" ? "대변 양" : "うんちの量"}</span><select value={stoolAmount} onChange={(change) => setStoolAmount(change.target.value as DiaperAmount | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(amountLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label><label><span>{locale === "ko" ? "대변 색상" : "うんちの色"}</span><select value={stoolColor} onChange={(change) => setStoolColor(change.target.value as StoolColor | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(stoolColorLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label><label><span>{locale === "ko" ? "대변 상태" : "うんちの状態"}</span><select value={stoolConsistency} onChange={(change) => setStoolConsistency(change.target.value as StoolConsistency | "")}><option value="">{locale === "ko" ? "선택 안 함" : "未選択"}</option>{Object.entries(consistencyLabels).map(([value, label]) => <option key={value} value={value}>{label[locale]}</option>)}</select></label></> }</>}
        <label><span>{locale === "ko" ? "메모 · 선택" : "メモ・任意"}</span><textarea rows={2} value={note} onChange={(change) => setNote(change.target.value)} /></label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="entry-submit" onClick={() => void save()}>{moveConfirmed ? (locale === "ko" ? "아이 변경하고 저장" : "移動して保存") : (locale === "ko" ? "수정 내용 저장" : "変更を保存")}</button>
      {!deleteConfirm ? <button className="delete-record" onClick={() => setDeleteConfirm(true)}>{locale === "ko" ? "기록 삭제" : "記録を削除"}</button> : <div className="delete-confirm"><span>{locale === "ko" ? "이 기록을 삭제할까요?" : "この記録を削除しますか？"}</span><button onClick={() => setDeleteConfirm(false)}>{locale === "ko" ? "취소" : "キャンセル"}</button><button onClick={() => void onDelete(event.id)}>{locale === "ko" ? "삭제" : "削除"}</button></div>}
    </section></div>
  );
}
