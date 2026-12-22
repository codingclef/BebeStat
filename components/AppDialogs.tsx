"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";
import appIcon from "@/public/bebestat-icon-192.png";
import type { Theme } from "@/lib/device-preferences";
import { LOCAL_SCOPE_ID, type Locale } from "@/lib/domain";
import type { RestoreLocalBackupResult } from "@/lib/local-backup";
import { releaseNotes } from "@/lib/release-notes";
import { localDateKey } from "@/lib/time";
import { BackupRestorePanel } from "./BackupRestorePanel";
import { ClockIcon, PlusIcon } from "./Icons";
import { appCopy } from "./record-display";

export function AppShell({ theme, children }: { theme: Theme; children: ReactNode }) {
  return (
    <main className="prototype-root" data-theme={theme}>
      <aside className="brand-rail" aria-label="BebeStat"><div className="brand-lockup"><Image src={appIcon} unoptimized alt="" width="64" height="64" preload /><strong>BebeStat</strong></div><div className="brand-statement"><p>Quiet care,<br />one record at a time.</p><span>하루의 작은 기록이<br />안심이 되도록.</span></div><div className="prototype-key"><span><i className="key-dot key-primary" />한 손 기록</span><span><i className="key-dot key-sun" />기기 우선 저장</span><span><i className="key-dot key-ink" />야간 집중</span></div></aside>
      <section className="app-frame" aria-label="BebeStat 앱">{children}</section>
    </main>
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
  onSubmit: () => Promise<void>;
  onRestored: (result: RestoreLocalBackupResult) => void;
  onLocale: (locale: Locale) => void;
}) {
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
  onStartTimer,
  onClose,
}: {
  locale: Locale;
  onStartTimer: (side: "LEFT" | "RIGHT") => void;
  onClose: () => void;
}) {
  const t = appCopy[locale];
  return (
    <div className="entry-backdrop" onMouseDown={onClose}>
      <section className="entry-sheet" role="dialog" aria-modal="true" aria-labelledby="entry-sheet-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
        <span className="entry-sheet-handle" aria-hidden="true" />
        <button className="entry-close" onClick={onClose}>{t.close}</button>
        <div className="entry-heading"><span className="entry-icon"><ClockIcon /></span><div><h2 id="entry-sheet-title">{t.breastSideTitle}</h2><p>{t.breastSideHelp}</p></div></div>
        <div className="side-start-grid">
          <button autoFocus onClick={() => onStartTimer("LEFT")}><span>{t.left}</span><strong>{t.startLeft}</strong></button>
          <button onClick={() => onStartTimer("RIGHT")}><span>{t.right}</span><strong>{t.startRight}</strong></button>
        </div>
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
  onCreateBaby: () => void;
  onClose: () => void;
}) {
  const t = appCopy[locale];
  const [maxBirthDate] = useState(() => localDateKey(new Date()));
  return (
    <div className="entry-backdrop" onMouseDown={onClose}>
      <section className="entry-sheet" role="dialog" aria-modal="true" aria-labelledby="entry-sheet-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
        <span className="entry-sheet-handle" aria-hidden="true" />
        <button className="entry-close" onClick={onClose}>{t.close}</button>
        <div className="entry-heading"><span className="entry-icon"><PlusIcon /></span><div><h2 id="entry-sheet-title">{t.addBaby}</h2><p>{locale === "ko" ? "출생일만 필수로 입력하면 바로 기록할 수 있어요." : "生年月日のみ入力すれば、すぐに記録できます。"}</p></div></div>
        <div className="sheet-form">
          <label><span>{locale === "ko" ? "표시 이름" : "表示名"}</span><input autoFocus value={babyName} onChange={(event) => setBabyName(event.target.value)} /></label>
          <label><span>{locale === "ko" ? "출생일 · 필수" : "生年月日・必須"}</span><input type="date" required max={maxBirthDate} value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label>
          <label><span>{locale === "ko" ? "출생 시각 · 선택" : "出生時刻・任意"}</span><input type="time" value={birthTime} onChange={(event) => setBirthTime(event.target.value)} /></label>
        </div>
        <button className="entry-submit" disabled={!birthDate} onClick={onCreateBaby}>{locale === "ko" ? "아이 추가하기" : "赤ちゃんを追加"}</button>
      </section>
    </div>
  );
}
