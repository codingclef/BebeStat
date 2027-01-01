"use client";

import Image from "next/image";
import appIcon from "@/public/bebestat-icon-192.png";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Baby, CareEvent, ExtraRecord, FamilyRecorder, FamilyRole, Locale } from "@/lib/domain";
import { LOCAL_SCOPE_ID } from "@/lib/domain";
import { ChildPhotoSheet } from "@/components/ChildPhotoSheet";
import { ChildPhotoViewerModal } from "@/components/ChildPhotoViewerModal";
import { useChildPhoto } from "@/lib/use-child-photo";
import { documentLanguage, readDevicePreferences, resolveTheme, saveLocale, saveThemePreference, type ThemePreference } from "@/lib/device-preferences";
import { synchronizeRestoredBacklog, useRemoteSync } from "@/lib/remote-sync";
import { LAST_BACKUP_AT_STORAGE_KEY } from "@/lib/local-backup";
import { rangesOverlap, recordingIncompleteRanges, RECORDING_INCOMPLETE_WINDOW_MS } from "@/lib/recording-quality";
import { needsWeekHistory } from "@/lib/care-repository";
import { analysisWeekStart, type AnalysisRange } from "@/lib/analysis-visualization";
import { getCareValidationIssues } from "@/lib/care-validation";
import { feedingIntervalsForBaby, nextFeedingEstimate } from "@/lib/next-feeding";
import { dynamicBottlePresets, lastCompletedBreastSide } from "@/lib/feeding-hints";
import { bottleDurationFromParts } from "@/lib/bottle-duration";
import { useCareData } from "@/lib/use-care-data";
import { completedSleepEndTimes } from "@/lib/last-wake";
import { useTimelineData } from "@/lib/use-timeline-data";
import { useWakeLock } from "@/lib/use-wake-lock";
import { babyAgeLabel, breastFeedingLimitReachedAt, formatClock, formatDuration, formatSleepDuration, sideTotals, tokyoDayStart, TOKYO_DAY_MS } from "@/lib/time";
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
import { AddBabySheet, AppShell, BreastStartSheet, EditBabySheet, Onboarding, ReleaseNotesSheet } from "./AppDialogs";
import { BottleEntrySheet, type BottleDraft } from "./BottleEntrySheet";
import { DataIssuesView } from "./DataIssuesView";
import { DevelopmentGuidesView } from "./DevelopmentGuidesView";
import { EditRecordSheet } from "./EditRecordSheet";
import { ExtraRecordIcon, ExtraRecordSheet, extraRecordTitle } from "./ExtraRecordSheet";
import { FeedingIntervalSettings } from "./FeedingIntervalSettings";
import { FeedingNotificationSetting } from "./FeedingNotificationSetting";
import { GrowthChartView } from "./GrowthChartView";
import { OutfitCard } from "./OutfitCard";
import { OutfitFeedbackSettings, OutfitProposalSheet, type OutfitProposal } from "./OutfitFeedback";
import { EmptyRecords, RecordList } from "./RecordList";
import { RevisionHistoryPanel } from "./RevisionHistoryPanel";
import { AnalysisView, OtherRecordSheet, V02EditSheet } from "./V02Views";
import { appCopy, backupTimeLabel, eventMaps, groupTimelineEvents, homeSummaryTime, nextFeedingBasis, syncTimeLabel, timelineCutoffForDays, wakeElapsedLabel } from "./record-display";
import { useEntrySheetBehavior } from "./useEntrySheetBehavior";
import { isExtraEventType } from "@/lib/extra-record";

type View = "home" | "timer" | "timeline" | "analysis" | "growth" | "development" | "issues" | "settings";
type EntrySheet = "breast" | "bottle" | "baby" | "other" | "release-notes" | ExtraRecord["kind"] | null;
type Filter = "all" | "feeding" | "diaper" | "sleep" | "measurement" | "observation" | "solid_food" | "supplement";
type Snackbar = { message: string; action?: string; onAction?: () => void; dismissOnNavigate?: boolean };
type FamilyInvite = { code: string; expiresAt: string; invitedEmail: string };

const TIMER_HOME_STORAGE_KEY = "bebestat-timer-home-v1";
const filterEventTypes: Record<Exclude<Filter, "all">, CareEvent["eventType"]> = {
  feeding: "FEEDING",
  diaper: "DIAPER",
  sleep: "SLEEP",
  measurement: "MEASUREMENT",
  observation: "OBSERVATION",
  solid_food: "SOLID_FOOD",
  supplement: "SUPPLEMENT",
};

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
  const [editingBaby, setEditingBaby] = useState<Baby | null>(null);
  const [snackbar, setSnackbar] = useState<Snackbar | null>(null);
  const [bottleOwner, setBottleOwner] = useState<{ scopeId: string; babyId: string } | null>(null);
  const [babyName, setBabyName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [birthTime, setBirthTime] = useState("");
  const [babySex, setBabySex] = useState<Baby["sex"]>(null);
  const analysisScrollRef = useRef<{ windowY: number; frameY: number } | null>(null);
  const previousViewRef = useRef<View>("home");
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
  const [analysisWeek, setAnalysisWeek] = useState<{ key: string; today: number; weeksBack: number } | null>(null);
  const t = appCopy[locale];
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
  const timelineWindowKey = `${activeBaby?.id ?? "none"}:${filter}`;
  const timelineWindowDays = timelineWindow.key === timelineWindowKey ? timelineWindow.days : 7;
  const timelineCutoff = timelineCutoffForDays(tick, timelineWindowDays);
  const clockOffset = data.snapshot.syncState?.serverClockOffsetMs;
  const timerNow = tick + (Number.isFinite(clockOffset) ? clockOffset ?? 0 : 0);
  const weekly = view === "analysis" && analysisRange === "SEVEN_DAYS";
  const weekKey = `${scopeId}:${activeBaby?.id}`;
  const today = tokyoDayStart(timerNow);
  // Keep the historical page backing an open editor mounted across Tokyo midnight.
  const activeWeek = weekly && analysisWeek?.key === weekKey && (analysisWeek.today === today || editingId)
    ? analysisWeek : null;
  const weeksBack = activeWeek?.weeksBack ?? 0;
  const weekStart = analysisWeekStart(activeWeek?.today ?? today, weeksBack);
  const historical = weekly && needsWeekHistory(weekStart, tick);
  const { snapshot: timelineSnapshot, pending, failed } = useTimelineData(
    scopeId, activeBaby?.id ?? null, weekly ? weekStart : timelineCutoff,
    weekly || filter === "all" ? null : filterEventTypes[filter],
    historical ? "week" : weekly ? "boundary" : "timeline",
  );
  const chartSnapshot = useMemo(() => historical ? { ...data.snapshot, ...timelineSnapshot } : data.snapshot,
    [data.snapshot, historical, timelineSnapshot]);
  const recentEdit = editingId ? data.snapshot.events.find((item) => item.id === editingId) : undefined;
  const editingEvent = recentEdit ?? (editingId ? timelineSnapshot.events.find((item) => item.id === editingId) : undefined);
  useEntrySheetBehavior(entrySheet !== null || !!editingEvent || editingBaby !== null || currentOutfitProposal !== null || openPhotoCrop !== null || openPhotoPreview);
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
  const bottlePresets = useMemo(() => activeBaby
    ? dynamicBottlePresets(data.snapshot.events, data.snapshot.feedingDetails, activeBaby.id, validationNow)
    : null, [activeBaby, data.snapshot.events, data.snapshot.feedingDetails, validationNow]);
  const lastBreastSide = useMemo(() => activeBaby
    ? lastCompletedBreastSide(data.snapshot.events, data.snapshot.feedingDetails, data.snapshot.feedingSegments, activeBaby.id)
    : null, [activeBaby, data.snapshot.events, data.snapshot.feedingDetails, data.snapshot.feedingSegments]);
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
    if (nextRange !== analysisRange) setAnalysisWeek(null);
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
    const previousView = previousViewRef.current;
    previousViewRef.current = view;
    const frameScreen = document.querySelector<HTMLElement>(".app-frame > .screen");
    const restoreScroll = previousView === "growth" && view === "analysis" ? analysisScrollRef.current : null;
    if (view !== "growth") analysisScrollRef.current = null;
    const animationFrame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: restoreScroll?.windowY ?? 0, behavior: "instant" });
      frameScreen?.scrollTo({ top: restoreScroll?.frameY ?? 0, behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(animationFrame);
  }, [view]);

  useEffect(() => {
    if (!snackbar) return;
    const timeout = window.setTimeout(() => setSnackbar(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [snackbar]);

  useEffect(() => {
    if (entrySheet === "bottle" || (!entrySheet && !editingId && !editingBaby)) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setEntrySheet(null); setEditingId(null); setEditingBaby(null); }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [editingBaby, editingId, entrySheet]);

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
    setBabySex(null);
    setEntrySheet("baby");
  }

  async function createBaby() {
    if (!birthDate) return;
    await data.createBaby({ displayName: babyName, birthDate, birthTime: birthTime || null, sex: babySex ?? null });
    setBabySex(null);
    setEntrySheet(null);
    showSaved(locale === "ko" ? `${babyName || "아기"}의 기록을 시작해요` : `${babyName || "赤ちゃん"}の記録を始めます`);
  }

  function openGrowthView() {
    const frameScreen = document.querySelector<HTMLElement>(".app-frame > .screen");
    analysisScrollRef.current = { windowY: window.scrollY, frameY: frameScreen?.scrollTop ?? 0 };
    navigate("growth");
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
    if (next !== "analysis" && next !== "growth") setAnalysisWeek(null);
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

  const timelineDayStart = tokyoDayStart(tick);
  const timelineGroups = useMemo(
    () => (view === "timeline" ? groupTimelineEvents(timelineSnapshot.events, timelineDayStart, locale) : []),
    [locale, timelineDayStart, timelineSnapshot.events, view],
  );

  if (!data.ready) return <AppShell theme={theme}><div className="loading-state"><Image src={appIcon} unoptimized alt="" width="64" height="64" preload /><strong>BebeStat</strong><span>{locale === "ko" ? "기록을 준비하고 있어요" : "記録を準備しています"}</span></div></AppShell>;

  if (data.error && data.snapshot.babies.length === 0) {
    return <AppShell theme={theme}><div className="loading-state error-state"><strong>{locale === "ko" ? "기록을 열지 못했어요" : "記録を開けませんでした"}</strong><span>{data.error}</span><button onClick={() => window.location.reload()}>{locale === "ko" ? "다시 시도" : "再試行"}</button></div></AppShell>;
  }

  if (!activeBaby) {
    return <AppShell theme={theme}><Onboarding locale={locale} scopeId={scopeId} canRestore={role === "owner"} babyName={babyName} setBabyName={setBabyName} birthDate={birthDate} setBirthDate={setBirthDate} birthTime={birthTime} setBirthTime={setBirthTime} babySex={babySex ?? null} setBabySex={setBabySex} onSubmit={createBaby} onRestored={syncRestoredBackup} onLocale={changeLocale} /></AppShell>;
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
              ["solid_food", extraRecordTitle("SOLID_FOOD", locale)],
              ["supplement", extraRecordTitle("SUPPLEMENT", locale)],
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

      {view === "analysis" && <AnalysisView locale={locale} baby={activeBaby} snapshot={data.snapshot} chartSnapshot={chartSnapshot}
        week={{ weeksBack, hasOlder: timelineSnapshot.hasOlder, pending, failed, historical,
          onChange: (value) => setAnalysisWeek({ key: weekKey, today, weeksBack: value }) }}
        now={tick} range={analysisRange} onRangeChange={changeAnalysisRange}
        onEditEvent={(id) => { setAnalysisWeek(activeWeek); setEditingId(id); }} onOpenGrowth={openGrowthView} incompleteRange={incompleteRange} onToggleIncomplete={async () => {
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

      {view === "growth" && <GrowthChartView locale={locale} baby={activeBaby} snapshot={data.snapshot} now={tick} onBack={() => navigate("analysis")} onRecordGrowth={() => setEntrySheet("GROWTH")} onEditEvent={setEditingId} />}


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
                  <button className={`baby-setting-main${baby.id === activeBaby.id ? " active" : ""}`} onClick={() => void data.setActiveBaby(baby.id)}>
                    <span className="baby-setting-info">
                      {baby.id === activeBaby.id && photo.url && (
                        /* eslint-disable-next-line @next/next/no-img-element -- authenticated, transient Blob not an optimizer route */
                        <img className="baby-setting-thumb" src={photo.url} width={30} height={30} alt="" />
                      )}
                      <span><strong>{baby.displayName}</strong><small>{babyAgeLabel(baby, locale)}{baby.sex ? ` · ${baby.sex === "MALE" ? (locale === "ko" ? "남아" : "男の子") : (locale === "ko" ? "여아" : "女の子")}` : ""}</small></span>
                    </span>
                    {baby.id === activeBaby.id && <CheckIcon />}
                  </button>
                  <button className="baby-edit-button" type="button" onClick={() => setEditingBaby(baby)}>{locale === "ko" ? "수정" : "編集"}</button>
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
        <button className={view === "analysis" || view === "growth" ? "active" : ""} aria-current={view === "analysis" || view === "growth" ? "page" : undefined} onClick={() => navigate("analysis")}><AnalysisIcon /><span>{t.analysis}</span></button>
        <button className={view === "settings" ? "active" : ""} aria-current={view === "settings" ? "page" : undefined} onClick={() => navigate("settings")}><SettingsIcon /><span>{t.more}</span></button>
      </nav>}

      {entrySheet === "bottle" && bottleOwner?.scopeId === scopeId && <BottleEntrySheet locale={locale} profileChanged={bottleOwner.babyId !== activeBaby.id} quickAmounts={bottlePresets?.amounts} isDynamicAmounts={bottlePresets?.isDynamic} onSave={saveBottle} onClose={closeBottleEntry} />}
      {openPhotoCrop && <ChildPhotoSheet key={photoKey}
        file={openPhotoCrop.file} name={activeBaby.displayName} locale={locale} linked={Boolean(photoFamily)}
        onClose={() => setPhotoCrop(null)} onSave={async (blob) => {
          await photo.change(blob, openPhotoCrop.revision);
          setPhotoResult({ key: photoKey, text: locale === "ko" ? "사진을 저장했어요." : "写真を保存しました。" });
        }} />}
      {openPhotoPreview && photo.url && <ChildPhotoViewerModal key={`${photoKey}:${photo.url}`}
        url={photo.url} name={activeBaby.displayName} ageLabel={babyAgeLabel(activeBaby, locale)} locale={locale}
        onClose={() => setPhotoPreview(null)} />}
      {entrySheet === "breast" && <BreastStartSheet locale={locale} lastSide={lastBreastSide} now={tick} onStartTimer={(side) => void startTimer(side)} onClose={() => setEntrySheet(null)} />}
      {entrySheet === "baby" && <AddBabySheet locale={locale} babyName={babyName} setBabyName={setBabyName} birthDate={birthDate} setBirthDate={setBirthDate} birthTime={birthTime} setBirthTime={setBirthTime} babySex={babySex ?? null} setBabySex={setBabySex} onCreateBaby={() => void createBaby()} onClose={() => setEntrySheet(null)} />}
      {editingBaby && <EditBabySheet key={editingBaby.id} baby={editingBaby} locale={locale} onClose={() => setEditingBaby(null)} onSave={async (input) => {
        await data.updateBaby(input);
        setEditingBaby(null);
        showSimpleSaved(locale === "ko" ? "아이 프로필을 수정했어요" : "赤ちゃんのプロフィールを更新しました");
      }} />}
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

      {editingEvent && (() => {
        const event = editingEvent;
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
          ? <EditRecordSheet event={event} babies={data.snapshot.babies} locale={locale} maps={recentEdit ? maps : timelineMaps} {...common} />
          : <V02EditSheet key={event.id} event={event} babies={data.snapshot.babies} locale={locale}
            snapshot={recentEdit ? data.snapshot : timelineSnapshot} allowSleepKind={view === "timeline"}
            onSetSleepKind={async (kind) => { await data.setSleepKind(event.id, kind); closeSaved(); }} {...common} />;
      })()}

      {snackbar && <div className="snackbar">
        <span role="status"><CheckIcon />{snackbar.message}</span>
        {snackbar.action && snackbar.onAction && <button onClick={snackbar.onAction}>{snackbar.action}</button>}
      </div>}
    </AppShell>
  );
}
