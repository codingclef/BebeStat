"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";
import appIcon from "@/public/bebestat-icon-192.png";
import type { Theme } from "@/lib/device-preferences";
import { LOCAL_SCOPE_ID, type Baby, type BabySex, type Locale } from "@/lib/domain";
import type { LastBreastSide } from "@/lib/feeding-hints";
import type { RestoreLocalBackupResult } from "@/lib/local-backup";
import { releaseNotes } from "@/lib/release-notes";
import { localDateKey } from "@/lib/time";
import { BackupRestorePanel } from "./BackupRestorePanel";
import { ClockIcon, PlusIcon } from "./Icons";
import { appCopy, homeSummaryTime } from "./record-display";

export function AppShell({ theme, children }: { theme: Theme; children: ReactNode }) {
  return (
    <main className="prototype-root" data-theme={theme}>
      <aside className="brand-rail" aria-label="BebeStat"><div className="brand-lockup"><Image src={appIcon} unoptimized alt="" width="64" height="64" preload /><strong>BebeStat</strong></div><div className="brand-statement"><p>Quiet care,<br />one record at a time.</p><span>하루의 작은 기록이<br />안심이 되도록.</span></div><div className="prototype-key"><span><i className="key-dot key-primary" />한 손 기록</span><span><i className="key-dot key-sun" />기기 우선 저장</span><span><i className="key-dot key-ink" />야간 집중</span></div></aside>
      <section className="app-frame" aria-label="BebeStat 앱">{children}</section>
    </main>
  );
}

function BabySexSelector({
  locale,
  value,
  onChange,
}: {
  locale: Locale;
  value: BabySex | null;
  onChange: (value: BabySex | null) => void;
}) {
  const options: Array<[BabySex | null, string]> = [
    [null, locale === "ko" ? "미지정" : "未設定"],
    ["MALE", locale === "ko" ? "남아" : "男の子"],
    ["FEMALE", locale === "ko" ? "여아" : "女の子"],
  ];
  return (
    <div className="baby-sex-field">
      <span>{locale === "ko" ? "성별 · 선택" : "性別・任意"}</span>
      <div className="baby-sex-options" role="group" aria-label={locale === "ko" ? "성별" : "性別"}>
        {options.map(([option, label]) => (
          <button
            key={option ?? "NONE"}
            type="button"
            className={value === option ? "active" : ""}
            aria-pressed={value === option}
            onClick={() => onChange(option)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Onboarding({
  locale,
  scopeId,
  canRestore,
  babyName,
  setBabyName,
  birthDate,
  setBirthDate,
  birthTime,
  setBirthTime,
  babySex,
  setBabySex,
  onSubmit,
  onRestored,
  onLocale,
}: {
  locale: Locale;
  scopeId: string;
  canRestore: boolean;
  babyName: string;
  setBabyName: (value: string) => void;
  birthDate: string;
  setBirthDate: (value: string) => void;
  birthTime: string;
  setBirthTime: (value: string) => void;
  babySex: BabySex | null;
  setBabySex: (value: BabySex | null) => void;
  onSubmit: () => Promise<void>;
  onRestored: (result: RestoreLocalBackupResult) => void;
  onLocale: (locale: Locale) => void;
}) {
  const [maxBirthDate] = useState(() => localDateKey(new Date()));
  return (
    <div className="onboarding-screen">
      <div className="onboarding-brand"><Image src={appIcon} unoptimized alt="" width="56" height="56" preload /><span>BebeStat</span></div>
      <div className="onboarding-copy"><p>{locale === "ko" ? "첫 기록을 준비해요" : "最初の記録を準備します"}</p><h1>{locale === "ko" ? "아이를 등록해주세요" : "赤ちゃんを登録してください"}</h1><span>{locale === "ko" ? "출생일만 필수예요. 이름과 시각·성별은 나중에도 바꿀 수 있어요." : "生年月日のみ必須です。名前・時刻・性別は後から変更できます。"}</span></div>
      <form className="onboarding-form" onSubmit={(event) => { event.preventDefault(); void onSubmit(); }}>
        <label><span>{locale === "ko" ? "표시 이름" : "表示名"}</span><input value={babyName} placeholder={locale === "ko" ? "아기 1" : "赤ちゃん 1"} onChange={(event) => setBabyName(event.target.value)} /></label>
        <label><span>{locale === "ko" ? "출생일 · 필수" : "生年月日・必須"}</span><input required type="date" max={maxBirthDate} value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label>
        <label><span>{locale === "ko" ? "출생 시각 · 선택" : "出生時刻・任意"}</span><input type="time" value={birthTime} onChange={(event) => setBirthTime(event.target.value)} /></label>
        <BabySexSelector locale={locale} value={babySex} onChange={setBabySex} />
        <button className="onboarding-submit" disabled={!birthDate}>{locale === "ko" ? "기록 시작하기" : "記録を始める"}</button>
      </form>
      {scopeId !== LOCAL_SCOPE_ID && canRestore && <BackupRestorePanel locale={locale} scopeId={scopeId} onRestored={onRestored} />}
      <div className="onboarding-language"><button className={locale === "ko" ? "active" : ""} onClick={() => onLocale("ko")}>한국어</button><button className={locale === "ja" ? "active" : ""} onClick={() => onLocale("ja")}>日本語</button></div>
    </div>
  );
}

export function ReleaseNotesSheet({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  const t = appCopy[locale];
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

export function BreastStartSheet({
  locale,
  lastSide = null,
  now,
  onStartTimer,
  onClose,
}: {
  locale: Locale;
  lastSide?: LastBreastSide | null;
  now?: number;
  onStartTimer: (side: "LEFT" | "RIGHT") => void;
  onClose: () => void;
}) {
  const t = appCopy[locale];
  const lastEndedLabel = lastSide && now !== undefined ? homeSummaryTime(lastSide.endedAt, now, locale) : "";
  const lastEndedToday = lastSide && now !== undefined && localDateKey(lastSide.endedAt) === localDateKey(now);
  const lastTimeText = lastEndedLabel
    ? (lastEndedToday ? `${t.today} ${lastEndedLabel}` : lastEndedLabel)
    : "";
  const endedSideText = lastSide
    ? (lastSide.side === "LEFT"
      ? (locale === "ko" ? "왼쪽 종료" : "左側で終了")
      : (locale === "ko" ? "오른쪽 종료" : "右側で終了"))
    : "";
  const nextBadge = locale === "ko" ? "다음 차례" : "次のおすすめ";
  return (
    <div className="entry-backdrop" onMouseDown={onClose}>
      <section className="entry-sheet" role="dialog" aria-modal="true" aria-labelledby="entry-sheet-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
        <span className="entry-sheet-handle" aria-hidden="true" />
        <button className="entry-close" onClick={onClose}>{t.close}</button>
        <div className="entry-heading"><span className="entry-icon"><ClockIcon /></span><div><h2 id="entry-sheet-title">{t.breastSideTitle}</h2><p>{t.breastSideHelp}</p></div></div>
        {lastSide && (
          <p className="last-side-hint">
            <span>{locale === "ko" ? (lastTimeText ? `직전 수유 · ${lastTimeText}` : "직전 수유") : (lastTimeText ? `前回の授乳・${lastTimeText}` : "前回の授乳")}</span>
            <strong>{endedSideText}</strong>
          </p>
        )}
        <div className="side-start-grid">
          <button autoFocus className={lastSide?.nextSide === "LEFT" ? "recommended" : undefined} onClick={() => onStartTimer("LEFT")}>
            <span>{t.left}{lastSide?.nextSide === "LEFT" && <em className="side-next-badge">{nextBadge}</em>}</span>
            <strong>{t.startLeft}</strong>
          </button>
          <button className={lastSide?.nextSide === "RIGHT" ? "recommended" : undefined} onClick={() => onStartTimer("RIGHT")}>
            <span>{t.right}{lastSide?.nextSide === "RIGHT" && <em className="side-next-badge">{nextBadge}</em>}</span>
            <strong>{t.startRight}</strong>
          </button>
        </div>
      </section>
    </div>
  );
}

export function EditBabySheet({
  baby,
  locale,
  onSave,
  onClose,
}: {
  baby: Baby;
  locale: Locale;
  onSave: (input: { babyId: string; displayName: string; birthDate: string; birthTime: string | null; sex: BabySex | null }) => Promise<void>;
  onClose: () => void;
}) {
  const t = appCopy[locale];
  const [maxBirthDate] = useState(() => localDateKey(new Date()));
  const [displayName, setDisplayName] = useState(baby.displayName);
  const [birthDate, setBirthDate] = useState(baby.birthDate);
  const [birthTime, setBirthTime] = useState(baby.birthTime ?? "");
  const [sex, setSex] = useState<BabySex | null>(baby.sex ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy || !birthDate) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ babyId: baby.id, displayName, birthDate, birthTime: birthTime || null, sex });
    } catch {
      setError(locale === "ko" ? "아이 프로필을 수정하지 못했어요. 입력값을 확인해 주세요." : "赤ちゃんのプロフィールを更新できませんでした。入力内容をご確認ください。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="entry-backdrop" onMouseDown={onClose}>
      <section className="entry-sheet edit-baby-sheet" role="dialog" aria-modal="true" aria-labelledby="edit-baby-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
        <span className="entry-sheet-handle" aria-hidden="true" />
        <button className="entry-close" type="button" onClick={onClose}>{t.close}</button>
        <div className="entry-heading">
          <span className="entry-icon"><PlusIcon /></span>
          <div>
            <h2 id="edit-baby-title">{locale === "ko" ? "아이 프로필 수정" : "赤ちゃんのプロフィールを編集"}</h2>
            <p>{locale === "ko" ? "이름과 출생일·출생 시각·성별을 수정할 수 있어요." : "名前と生年月日・出生時刻・性別を編集できます。"}</p>
          </div>
        </div>
        <div className="sheet-form">
          <label><span>{locale === "ko" ? "표시 이름" : "表示名"}</span><input autoFocus maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
          <label><span>{locale === "ko" ? "출생일 · 필수" : "生年月日・必須"}</span><input type="date" required max={maxBirthDate} value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label>
          <label><span>{locale === "ko" ? "출생 시각 · 선택" : "出生時刻・任意"}</span><input type="time" value={birthTime} onChange={(event) => setBirthTime(event.target.value)} /></label>
          <BabySexSelector locale={locale} value={sex} onChange={setSex} />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="entry-submit" type="button" disabled={!birthDate || busy} onClick={() => void submit()}>{locale === "ko" ? "수정 내용 저장" : "変更を保存"}</button>
      </section>
    </div>
  );
}

export function AddBabySheet({
  locale,
  babyName,
  setBabyName,
  birthDate,
  setBirthDate,
  birthTime,
  setBirthTime,
  babySex,
  setBabySex,
  onCreateBaby,
  onClose,
}: {
  locale: Locale;
  babyName: string;
  setBabyName: (value: string) => void;
  birthDate: string;
  setBirthDate: (value: string) => void;
  birthTime: string;
  setBirthTime: (value: string) => void;
  babySex: BabySex | null;
  setBabySex: (value: BabySex | null) => void;
  onCreateBaby: () => void;
  onClose: () => void;
}) {
  const t = appCopy[locale];
  const [maxBirthDate] = useState(() => localDateKey(new Date()));
  return (
    <div className="entry-backdrop" onMouseDown={onClose}>
      <section className="entry-sheet" role="dialog" aria-modal="true" aria-labelledby="entry-sheet-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
        <span className="entry-sheet-handle" aria-hidden="true" />
        <button className="entry-close" type="button" onClick={onClose}>{t.close}</button>
        <div className="entry-heading"><span className="entry-icon"><PlusIcon /></span><div><h2 id="entry-sheet-title">{t.addBaby}</h2><p>{locale === "ko" ? "출생일만 필수로 입력하면 바로 기록할 수 있어요." : "生年月日のみ入力すれば、すぐに記録できます。"}</p></div></div>
        <div className="sheet-form">
          <label><span>{locale === "ko" ? "표시 이름" : "表示名"}</span><input autoFocus value={babyName} onChange={(event) => setBabyName(event.target.value)} /></label>
          <label><span>{locale === "ko" ? "출생일 · 필수" : "生年月日・必須"}</span><input type="date" required max={maxBirthDate} value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label>
          <label><span>{locale === "ko" ? "출생 시각 · 선택" : "出生時刻・任意"}</span><input type="time" value={birthTime} onChange={(event) => setBirthTime(event.target.value)} /></label>
          <BabySexSelector locale={locale} value={babySex} onChange={setBabySex} />
        </div>
        <button className="entry-submit" disabled={!birthDate} onClick={onCreateBaby}>{locale === "ko" ? "아이 추가하기" : "赤ちゃんを追加"}</button>
      </section>
    </div>
  );
}
