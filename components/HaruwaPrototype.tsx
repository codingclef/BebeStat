"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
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
  SettingsIcon,
  SunIcon,
  TimelineIcon,
} from "./Icons";

type Locale = "ko" | "ja";
type Theme = "light" | "dark";
type View = "home" | "timer" | "timeline" | "settings";
type RecordType = "breast" | "bottle" | "diaper";
type EntrySheet = "breast" | "bottle" | null;

type BabyRecord = {
  id: number;
  type: RecordType;
  time: string;
  title: { ko: string; ja: string };
  detail: { ko: string; ja: string };
};

const copy = {
  ko: {
    age: "생후 5일 · 112시간",
    synced: "방금 동기화",
    last24: "최근 24시간",
    feeding: "수유 횟수",
    urine: "소변",
    stool: "대변",
    quick: "빠른 기록",
    breastStart: "모유 시작",
    bottle: "분유 기록",
    recent: "최근 기록",
    seeAll: "전체 보기",
    home: "홈",
    records: "기록",
    settings: "설정",
    feedingNow: "모유 수유 중",
    screenOn: "화면 켜짐",
    leftFeed: "왼쪽 수유",
    rightFeed: "오른쪽 수유",
    total: "전체",
    left: "왼쪽",
    right: "오른쪽",
    pause: "일시정지",
    resume: "계속하기",
    finish: "수유 끝내기",
    timerNote: "30분이 지나면 확인만 안내하고 자동으로 종료하지 않아요.",
    timeline: "타임라인",
    all: "전체",
    feedingFilter: "수유",
    diaperFilter: "기저귀",
    today: "오늘",
    details: "세부 기록",
    occurredAt: "발생 시각",
    recordedBy: "기록한 사람",
    me: "나",
    close: "닫기",
    preferences: "앱 설정",
    language: "표시 언어",
    theme: "화면 테마",
    light: "밝게",
    dark: "어둡게",
    family: "가족과 데이터",
    prototype: "Phase 0 프로토타입",
    localOnly: "현재 기록은 시안용이며 서버에 저장되지 않아요.",
    undone: "실행 취소",
    togetherStool: "대변도 함께",
    togetherUrine: "소변도 함께",
    breastSideTitle: "어느 쪽부터 시작할까요?",
    breastSideHelp: "실제로 먼저 수유할 쪽을 선택하면 타이머가 시작돼요.",
    startLeft: "왼쪽부터",
    startRight: "오른쪽부터",
    bottleTitle: "분유 섭취량",
    bottleHelp: "아기가 실제로 먹은 양을 선택하거나 직접 입력해주세요.",
    quickAmount: "빠른 선택",
    amountLabel: "먹은 양",
    amountUnknown: "양을 기록하지 못했어요",
    saveBottle: "분유 기록하기",
    amountRequired: "섭취량을 선택하거나 ‘양 모름’을 선택해주세요.",
  },
  ja: {
    age: "生後5日 · 112時間",
    synced: "同期済み",
    last24: "直近24時間",
    feeding: "授乳回数",
    urine: "おしっこ",
    stool: "うんち",
    quick: "クイック記録",
    breastStart: "母乳を開始",
    bottle: "ミルクを記録",
    recent: "最近の記録",
    seeAll: "すべて見る",
    home: "ホーム",
    records: "記録",
    settings: "設定",
    feedingNow: "授乳中",
    screenOn: "画面オン",
    leftFeed: "左側の授乳",
    rightFeed: "右側の授乳",
    total: "合計",
    left: "左",
    right: "右",
    pause: "一時停止",
    resume: "再開",
    finish: "授乳を終了",
    timerNote: "30分後に確認を表示しますが、自動では終了しません。",
    timeline: "タイムライン",
    all: "すべて",
    feedingFilter: "授乳",
    diaperFilter: "おむつ",
    today: "今日",
    details: "詳細",
    occurredAt: "発生時刻",
    recordedBy: "記録者",
    me: "自分",
    close: "閉じる",
    preferences: "アプリ設定",
    language: "表示言語",
    theme: "画面テーマ",
    light: "ライト",
    dark: "ダーク",
    family: "家族とデータ",
    prototype: "Phase 0 プロトタイプ",
    localOnly: "現在の記録はデモ用で、サーバーには保存されません。",
    undone: "元に戻す",
    togetherStool: "うんちも追加",
    togetherUrine: "おしっこも追加",
    breastSideTitle: "どちらから始めますか？",
    breastSideHelp: "最初に授乳する側を選ぶと、タイマーが始まります。",
    startLeft: "左から",
    startRight: "右から",
    bottleTitle: "ミルクの摂取量",
    bottleHelp: "実際に飲んだ量を選ぶか、直接入力してください。",
    quickAmount: "クイック選択",
    amountLabel: "飲んだ量",
    amountUnknown: "量を記録できなかった",
    saveBottle: "ミルクを記録",
    amountRequired: "摂取量または「量不明」を選択してください。",
  },
} as const;

const initialRecords: BabyRecord[] = [
  {
    id: 1,
    type: "breast",
    time: "08:42",
    title: { ko: "모유", ja: "母乳" },
    detail: { ko: "왼쪽 8분 · 오른쪽 6분", ja: "左 8分 · 右 6分" },
  },
  {
    id: 2,
    type: "diaper",
    time: "07:15",
    title: { ko: "기저귀", ja: "おむつ" },
    detail: { ko: "소변 + 대변", ja: "おしっこ + うんち" },
  },
  {
    id: 3,
    type: "bottle",
    time: "05:38",
    title: { ko: "분유", ja: "ミルク" },
    detail: { ko: "80ml 섭취", ja: "80ml 飲んだ" },
  },
  {
    id: 4,
    type: "diaper",
    time: "03:10",
    title: { ko: "기저귀", ja: "おむつ" },
    detail: { ko: "소변", ja: "おしっこ" },
  },
];

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function currentTime() {
  return new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

export function HaruwaPrototype() {
  const [locale, setLocale] = useState<Locale>("ko");
  const [theme, setTheme] = useState<Theme>("light");
  const [view, setView] = useState<View>("home");
  const [baby, setBaby] = useState("haru");
  const [records, setRecords] = useState(initialRecords);
  const [filter, setFilter] = useState<"all" | "feeding" | "diaper">("all");
  const [expandedRecord, setExpandedRecord] = useState<number | null>(null);
  const [snackbar, setSnackbar] = useState<{ message: string; action?: string; onAction?: () => void } | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerPaused, setTimerPaused] = useState(false);
  const [activeSide, setActiveSide] = useState<"left" | "right">("left");
  const [leftSeconds, setLeftSeconds] = useState(0);
  const [rightSeconds, setRightSeconds] = useState(0);
  const [entrySheet, setEntrySheet] = useState<EntrySheet>(null);
  const [bottleAmount, setBottleAmount] = useState("");
  const [bottleUnknown, setBottleUnknown] = useState(false);
  const t = copy[locale];

  useEffect(() => {
    if (!snackbar) return;
    const timeout = window.setTimeout(() => setSnackbar(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [snackbar]);

  useEffect(() => {
    if (!timerRunning || timerPaused) return;
    const interval = window.setInterval(() => {
      if (activeSide === "left") setLeftSeconds((seconds) => seconds + 1);
      else setRightSeconds((seconds) => seconds + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeSide, timerPaused, timerRunning]);

  useEffect(() => {
    if (!entrySheet) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEntrySheet(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [entrySheet]);

  const filteredRecords = useMemo(() => {
    if (filter === "feeding") return records.filter((record) => record.type !== "diaper");
    if (filter === "diaper") return records.filter((record) => record.type === "diaper");
    return records;
  }, [filter, records]);

  function showSaved(message: string, action?: string, onAction?: () => void) {
    setSnackbar({ message, action, onAction });
  }

  function addRecord(record: Omit<BabyRecord, "id">) {
    const id = Date.now();
    setRecords((current) => [{ id, ...record }, ...current]);
    return id;
  }

  function openBottleEntry() {
    setBottleAmount("");
    setBottleUnknown(false);
    setEntrySheet("bottle");
  }

  function saveBottle() {
    const amount = Number(bottleAmount);
    if (!bottleUnknown && (bottleAmount === "" || !Number.isFinite(amount) || amount < 0)) return;
    const detail = bottleUnknown
      ? { ko: "양 모름", ja: "量不明" }
      : { ko: `${amount}ml 섭취`, ja: `${amount}ml 飲んだ` };
    const id = addRecord({
      type: "bottle",
      time: currentTime(),
      title: { ko: "분유", ja: "ミルク" },
      detail,
    });
    setEntrySheet(null);
    const savedMessage = bottleUnknown
      ? (locale === "ko" ? "분유를 ‘양 모름’으로 기록했어요" : "ミルクを「量不明」で記録しました")
      : (locale === "ko" ? `분유 ${amount}ml를 기록했어요` : `ミルク${amount}mlを記録しました`);
    showSaved(savedMessage, t.undone, () => {
      setRecords((current) => current.filter((record) => record.id !== id));
      setSnackbar(null);
    });
  }

  function quickDiaper(kind: "urine" | "stool") {
    const id = addRecord({
      type: "diaper",
      time: currentTime(),
      title: { ko: "기저귀", ja: "おむつ" },
      detail: kind === "urine" ? { ko: "소변", ja: "おしっこ" } : { ko: "대변", ja: "うんち" },
    });
    const addOther = () => {
      setRecords((current) => current.map((record) => record.id === id ? { ...record, detail: { ko: "소변 + 대변", ja: "おしっこ + うんち" } } : record));
      setSnackbar({ message: locale === "ko" ? "한 기저귀에 함께 기록했어요" : "同じおむつに追加しました" });
    };
    showSaved(
      kind === "urine" ? (locale === "ko" ? "소변을 기록했어요" : "おしっこを記録しました") : (locale === "ko" ? "대변을 기록했어요" : "うんちを記録しました"),
      kind === "urine" ? t.togetherStool : t.togetherUrine,
      addOther,
    );
  }

  function startTimer(side: "left" | "right") {
    setLeftSeconds(0);
    setRightSeconds(0);
    setActiveSide(side);
    setTimerPaused(false);
    setTimerRunning(true);
    setEntrySheet(null);
    setView("timer");
  }

  function finishTimer() {
    const total = leftSeconds + rightSeconds;
    addRecord({
      type: "breast",
      time: currentTime(),
      title: { ko: "모유", ja: "母乳" },
      detail: {
        ko: `왼쪽 ${Math.floor(leftSeconds / 60)}분 · 오른쪽 ${Math.floor(rightSeconds / 60)}분`,
        ja: `左 ${Math.floor(leftSeconds / 60)}分 · 右 ${Math.floor(rightSeconds / 60)}分`,
      },
    });
    setTimerRunning(false);
    setView("home");
    showSaved(locale === "ko" ? `수유 ${Math.max(1, Math.floor(total / 60))}분을 기록했어요` : `授乳 ${Math.max(1, Math.floor(total / 60))}分を記録しました`);
  }

  function navigate(next: Exclude<View, "timer">) {
    setView(next);
    setExpandedRecord(null);
  }

  const babyName = baby === "haru" ? (locale === "ko" ? "하루" : "ハル") : (locale === "ko" ? "아기 2" : "赤ちゃん 2");
  const totalSeconds = leftSeconds + rightSeconds;
  const bottleAmountValue = Number(bottleAmount);
  const canSaveBottle = bottleUnknown || (bottleAmount !== "" && Number.isFinite(bottleAmountValue) && bottleAmountValue >= 0);

  return (
    <main className="prototype-root" data-theme={theme}>
      <aside className="brand-rail" aria-label="BebeStat 프로토타입 안내">
        <div className="brand-lockup">
          <Image unoptimized src="/bebestat-icon-192.png" alt="" width="64" height="64" priority />
          <div><strong>BebeStat</strong></div>
        </div>
        <div className="brand-statement">
          <p>Quiet care,<br />one record at a time.</p>
          <span>하루의 작은 기록이<br />안심이 되도록.</span>
        </div>
        <div className="prototype-key">
          <span><i className="key-dot key-sage" />한 손 기록</span>
          <span><i className="key-dot key-sun" />따뜻한 피드백</span>
          <span><i className="key-dot key-ink" />야간 집중</span>
        </div>
      </aside>

      <section className="app-frame" aria-label="BebeStat 앱">
        <div className="device-status" aria-hidden="true"><span>9:41</span><span className="device-signals">● ● ◕</span></div>

        {view === "home" && (
          <div className="screen screen-home">
            <header className="app-header">
              <label className="baby-picker">
                <span className="sr-only">{locale === "ko" ? "아이 선택" : "赤ちゃんを選択"}</span>
                <select value={baby} onChange={(event) => setBaby(event.target.value)}>
                  <option value="haru">{locale === "ko" ? "하루" : "ハル"}</option>
                  <option value="baby2">{locale === "ko" ? "아기 2" : "赤ちゃん 2"}</option>
                </select>
                <ChevronIcon />
              </label>
              <span className="sync-status"><i><CheckIcon /></i>{t.synced}</span>
            </header>
            <p className="baby-age">{t.age}</p>

            <section className="summary-section" aria-labelledby="summary-title">
              <p className="eyebrow" id="summary-title">{t.last24}</p>
              <div className="metric-row">
                <div><strong>8</strong><span>{t.feeding}</span></div>
                <div><strong>6</strong><span>{t.urine}</span></div>
                <div><strong>2</strong><span>{t.stool}</span></div>
              </div>
            </section>

            <section className="quick-section" aria-labelledby="quick-title">
              <p className="eyebrow" id="quick-title">{t.quick}</p>
              <div className="quick-grid">
                <button className="quick-action quick-primary" onClick={() => setEntrySheet("breast")}><ClockIcon /><span>{t.breastStart}</span></button>
                <button className="quick-action" onClick={openBottleEntry}><BottleIcon /><span>{t.bottle}</span></button>
                <button className="quick-action" onClick={() => quickDiaper("urine")}><DropIcon /><span>{t.urine}</span></button>
                <button className="quick-action" onClick={() => quickDiaper("stool")}><DiaperIcon /><span>{t.stool}</span></button>
              </div>
            </section>

            <section className="recent-section" aria-labelledby="recent-title">
              <div className="section-heading"><p className="eyebrow" id="recent-title">{t.recent}</p><button onClick={() => navigate("timeline")}>{t.seeAll}</button></div>
              <RecordList records={records.slice(0, 3)} locale={locale} expandedRecord={expandedRecord} setExpandedRecord={setExpandedRecord} t={t} />
            </section>
          </div>
        )}

        {view === "timer" && (
          <div className="screen timer-screen">
            <header className="timer-header">
              <button className="icon-button" aria-label={locale === "ko" ? "뒤로" : "戻る"} onClick={() => setView("home")}><ArrowLeftIcon /></button>
              <span>{babyName}</span>
              <span className="wake-status"><i />{t.screenOn}</span>
            </header>
            <div className="timer-state"><span>{t.feedingNow}</span><strong>{timerPaused ? (locale === "ko" ? "잠시 멈춤" : "一時停止中") : activeSide === "left" ? t.leftFeed : t.rightFeed}</strong></div>
            <div className="timer-clock">
              <span>{activeSide === "left" ? t.left : t.right}</span>
              <strong>{formatDuration(activeSide === "left" ? leftSeconds : rightSeconds)}</strong>
              <small>{t.total} {formatDuration(totalSeconds)}</small>
            </div>
            <div className="side-switch" role="group" aria-label={locale === "ko" ? "수유 방향" : "授乳側"}>
              <button className={activeSide === "left" ? "active" : ""} onClick={() => setActiveSide("left")}><span>{t.left}</span><strong>{formatDuration(leftSeconds)}</strong></button>
              <button className={activeSide === "right" ? "active" : ""} onClick={() => setActiveSide("right")}><span>{t.right}</span><strong>{formatDuration(rightSeconds)}</strong></button>
            </div>
            <div className="timer-actions">
              <button className="timer-secondary" onClick={() => setTimerPaused((paused) => !paused)}>{timerPaused ? t.resume : t.pause}</button>
              <button className="timer-finish" onClick={finishTimer}>{t.finish}</button>
            </div>
            <p className="timer-note">{t.timerNote}</p>
          </div>
        )}

        {view === "timeline" && (
          <div className="screen timeline-screen">
            <header className="title-header"><div><p>{babyName}</p><h1>{t.timeline}</h1></div><button className="add-record-button" aria-label={locale === "ko" ? "기록 추가" : "記録を追加"}><PlusIcon /></button></header>
            <div className="filter-row" role="group" aria-label={locale === "ko" ? "기록 종류" : "記録の種類"}>
              {(["all", "feeding", "diaper"] as const).map((value) => (
                <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>
                  {value === "all" ? t.all : value === "feeding" ? t.feedingFilter : t.diaperFilter}
                </button>
              ))}
            </div>
            <p className="date-label">{t.today} · 8월 25일</p>
            <RecordList records={filteredRecords} locale={locale} expandedRecord={expandedRecord} setExpandedRecord={setExpandedRecord} t={t} detailed />
          </div>
        )}

        {view === "settings" && (
          <div className="screen settings-screen">
            <header className="title-header"><div><p>BebeStat</p><h1>{t.preferences}</h1></div><Image unoptimized src="/bebestat-icon-192.png" alt="" width="48" height="48" /></header>
            <section className="setting-section">
              <div className="setting-copy"><strong>{t.language}</strong><span>{locale === "ko" ? "부모별로 따로 저장돼요" : "保護者ごとに保存されます"}</span></div>
              <div className="segmented-control">
                <button className={locale === "ko" ? "active" : ""} onClick={() => setLocale("ko")}>한국어</button>
                <button className={locale === "ja" ? "active" : ""} onClick={() => setLocale("ja")}>日本語</button>
              </div>
            </section>
            <section className="setting-section">
              <div className="setting-copy"><strong>{t.theme}</strong><span>{locale === "ko" ? "새벽 기록에는 어두운 화면을 권장해요" : "夜間はダーク画面がおすすめです"}</span></div>
              <div className="theme-options">
                <button className={theme === "light" ? "active" : ""} onClick={() => setTheme("light")}><SunIcon /><span>{t.light}</span></button>
                <button className={theme === "dark" ? "active" : ""} onClick={() => setTheme("dark")}><MoonIcon /><span>{t.dark}</span></button>
              </div>
            </section>
            <section className="about-prototype"><span>{t.prototype}</span><strong>BebeStat 0.1.0</strong><p>{t.localOnly}</p></section>
          </div>
        )}

        {view !== "timer" && (
          <nav className="bottom-nav" aria-label={locale === "ko" ? "주 메뉴" : "メインメニュー"}>
            <button className={view === "home" ? "active" : ""} onClick={() => navigate("home")}><HomeIcon /><span>{t.home}</span></button>
            <button className={view === "timeline" ? "active" : ""} onClick={() => navigate("timeline")}><TimelineIcon /><span>{t.records}</span></button>
            <button className={view === "settings" ? "active" : ""} onClick={() => navigate("settings")}><SettingsIcon /><span>{t.settings}</span></button>
          </nav>
        )}

        {entrySheet && (
          <div className="entry-backdrop" onMouseDown={() => setEntrySheet(null)}>
            <section
              className="entry-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="entry-sheet-title"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <span className="entry-sheet-handle" aria-hidden="true" />
              <button className="entry-close" onClick={() => setEntrySheet(null)}>{t.close}</button>

              {entrySheet === "breast" ? (
                <>
                  <div className="entry-heading">
                    <span className="entry-icon"><ClockIcon /></span>
                    <div><h2 id="entry-sheet-title">{t.breastSideTitle}</h2><p>{t.breastSideHelp}</p></div>
                  </div>
                  <div className="side-start-grid">
                    <button autoFocus onClick={() => startTimer("left")}><span>{t.left}</span><strong>{t.startLeft}</strong></button>
                    <button onClick={() => startTimer("right")}><span>{t.right}</span><strong>{t.startRight}</strong></button>
                  </div>
                </>
              ) : (
                <>
                  <div className="entry-heading">
                    <span className="entry-icon"><BottleIcon /></span>
                    <div><h2 id="entry-sheet-title">{t.bottleTitle}</h2><p>{t.bottleHelp}</p></div>
                  </div>
                  <fieldset className="amount-choice">
                    <legend>{t.quickAmount}</legend>
                    <div className="amount-chips">
                      {[40, 60, 80, 100].map((amount) => (
                        <button
                          type="button"
                          key={amount}
                          autoFocus={amount === 40}
                          className={!bottleUnknown && bottleAmount === String(amount) ? "active" : ""}
                          aria-pressed={!bottleUnknown && bottleAmount === String(amount)}
                          onClick={() => { setBottleAmount(String(amount)); setBottleUnknown(false); }}
                        >
                          {amount}<span>ml</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <label className="amount-field">
                    <span>{t.amountLabel}</span>
                    <span className="amount-input-wrap">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="1"
                        value={bottleUnknown ? "" : bottleAmount}
                        disabled={bottleUnknown}
                        placeholder="0"
                        onChange={(event) => { setBottleAmount(event.target.value); setBottleUnknown(false); }}
                      />
                      <b>ml</b>
                    </span>
                  </label>
                  <button
                    className={`unknown-amount${bottleUnknown ? " active" : ""}`}
                    type="button"
                    aria-pressed={bottleUnknown}
                    onClick={() => { setBottleUnknown((value) => !value); setBottleAmount(""); }}
                  >
                    <span>{bottleUnknown && <CheckIcon />}</span>{t.amountUnknown}
                  </button>
                  <button
                    className="entry-submit"
                    type="button"
                    disabled={!canSaveBottle}
                    title={!canSaveBottle ? t.amountRequired : undefined}
                    onClick={saveBottle}
                  >
                    {t.saveBottle}
                  </button>
                </>
              )}
            </section>
          </div>
        )}

        {snackbar && (
          <div className="snackbar" role="status">
            <span><CheckIcon />{snackbar.message}</span>
            {snackbar.action && snackbar.onAction && <button onClick={snackbar.onAction}>{snackbar.action}</button>}
          </div>
        )}
      </section>
    </main>
  );
}

function RecordList({ records, locale, expandedRecord, setExpandedRecord, t, detailed = false }: {
  records: BabyRecord[];
  locale: Locale;
  expandedRecord: number | null;
  setExpandedRecord: (id: number | null) => void;
  t: typeof copy.ko | typeof copy.ja;
  detailed?: boolean;
}) {
  return (
    <div className="record-list">
      {records.map((record) => {
        const isExpanded = expandedRecord === record.id;
        return (
          <article className={`record-row record-${record.type}`} key={record.id}>
            <button className="record-summary" aria-expanded={isExpanded} onClick={() => setExpandedRecord(isExpanded ? null : record.id)}>
              <span className="record-mark">{record.type === "breast" ? <ClockIcon /> : record.type === "bottle" ? <BottleIcon /> : <DiaperIcon />}</span>
              <time>{record.time}</time>
              <span className="record-copy"><strong>{record.title[locale]}</strong><small>{record.detail[locale]}</small></span>
              <ChevronIcon className={isExpanded ? "turned" : ""} />
            </button>
            <div className="record-expansion" data-open={isExpanded}>
              <div>
                <dl>
                  <div><dt>{t.occurredAt}</dt><dd>{record.time}</dd></div>
                  <div><dt>{t.recordedBy}</dt><dd>{t.me}</dd></div>
                </dl>
                {detailed && <button className="text-action">{locale === "ko" ? "기록 수정" : "記録を編集"}</button>}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
