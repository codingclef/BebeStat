"use client";

import Image from "next/image";
import appIcon from "@/public/bebestat-icon-192.png";
import { useEffect, useMemo, useState } from "react";
import {
  backupFileName,
  collectLocalBackup,
  encryptLocalBackup,
  LAST_BACKUP_AT_STORAGE_KEY,
  summarizeLocalBackup,
  type LocalBackupPayload,
} from "@/lib/local-backup";
import { getHaruwaDatabase } from "@/lib/local-db";

type PreparedBackup = { file: File; url: string };

function formatBackupDate(value: string | null) {
  if (!value) return "기록 없음";
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function savePreparedFile(prepared: PreparedBackup) {
  const anchor = document.createElement("a");
  anchor.href = prepared.url;
  anchor.download = prepared.file.name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

export function EmergencyBackup() {
  const [backup, setBackup] = useState<LocalBackupPayload | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [prepared, setPrepared] = useState<PreparedBackup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    void collectLocalBackup(getHaruwaDatabase())
      .then((value) => { if (!cancelled) setBackup(value); })
      .catch(() => { if (!cancelled) setError("이 기기의 기록을 읽지 못했어요. 앱을 삭제하지 말고 알려주세요."); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => () => {
    if (prepared) URL.revokeObjectURL(prepared.url);
  }, [prepared]);

  const summary = useMemo(() => backup ? summarizeLocalBackup(backup) : null, [backup]);
  const canPrepare = Boolean(backup && password.length >= 8 && password === confirmation && !busy);

  async function prepareBackup() {
    if (!canPrepare) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const latest = await collectLocalBackup(getHaruwaDatabase());
      const encrypted = await encryptLocalBackup(latest, password);
      const blob = new Blob([JSON.stringify(encrypted)], { type: "application/json" });
      const file = new File([blob], backupFileName(latest.exportedAt), { type: "application/json" });
      if (prepared) URL.revokeObjectURL(prepared.url);
      setBackup(latest);
      setPrepared({ file, url: URL.createObjectURL(file) });
      setMessage("암호화된 백업 파일을 만들었어요. 이제 파일에 저장해주세요.");
    } catch {
      setError("백업 파일을 만들지 못했어요. 앱을 닫지 말고 다시 시도해주세요.");
    } finally {
      setBusy(false);
    }
  }

  async function shareOrSave() {
    if (!prepared) return;
    setError("");
    try {
      if (navigator.share && navigator.canShare?.({ files: [prepared.file] })) {
        await navigator.share({
          files: [prepared.file],
          title: "BebeStat 기기 백업",
          text: "새 프로젝트로 옮기기 전 보관하는 암호화 백업 파일입니다.",
        });
      } else {
        savePreparedFile(prepared);
      }
      window.localStorage.setItem(LAST_BACKUP_AT_STORAGE_KEY, new Date().toISOString());
      setMessage("백업 파일 저장을 요청했어요. 파일 앱이나 다운로드 목록에서 파일을 확인해주세요.");
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      savePreparedFile(prepared);
      window.localStorage.setItem(LAST_BACKUP_AT_STORAGE_KEY, new Date().toISOString());
      setMessage("다운로드를 시작했어요. 다운로드 목록에서 파일을 확인해주세요.");
    }
  }

  return (
    <main className="rescue-screen">
      <section className="rescue-shell" aria-labelledby="rescue-title">
        <header className="rescue-header">
          <Image src={appIcon} unoptimized alt="" width={58} height={58} preload />
          <div>
            <p className="rescue-brand">BebeStat · 기기 백업</p>
            <h1 id="rescue-title">이 기기의 기록을 먼저 지켜둘게요</h1>
          </div>
        </header>

        <p className="rescue-lead">Supabase에 연결하지 않고, 지금 이 휴대폰에 남아 있는 아이와 돌봄 기록을 직접 읽어 암호화합니다.</p>

        <section className="rescue-summary" aria-label="이 기기에 저장된 기록 요약">
          {!summary ? (
            <p className="rescue-loading">기기 기록을 확인하고 있어요…</p>
          ) : (
            <>
              <div><span>아이</span><strong>{summary.babyCount}명</strong></div>
              <div><span>전체 기록</span><strong>{summary.activeEventCount}건</strong></div>
              <div><span>수유</span><strong>{summary.feedingCount}건</strong></div>
              <div><span>기저귀</span><strong>{summary.diaperCount}건</strong></div>
              <p className="rescue-range">{formatBackupDate(summary.firstOccurredAt)}부터<br />{formatBackupDate(summary.lastOccurredAt)}까지</p>
            </>
          )}
        </section>

        <div className="rescue-warning" role="note">
          <strong>백업 파일을 확인하기 전에는</strong>
          <span>BebeStat 로그아웃, 홈 화면 앱 삭제, Safari·Chrome 사이트 데이터 삭제를 하지 마세요.</span>
        </div>

        <section className="rescue-form" aria-labelledby="password-title">
          <div className="rescue-section-heading">
            <span>1</span>
            <div><h2 id="password-title">백업 비밀번호 만들기</h2><p>나중에 복원할 때 필요해요. 8자 이상 입력해주세요.</p></div>
          </div>
          <label><span>비밀번호</span><input type="password" autoComplete="new-password" value={password} onChange={(event) => { setPassword(event.target.value); setPrepared(null); setMessage(""); }} /></label>
          <label><span>비밀번호 확인</span><input type="password" autoComplete="new-password" value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setPrepared(null); setMessage(""); }} /></label>
          {confirmation && password !== confirmation && <p className="rescue-field-error">두 비밀번호가 달라요.</p>}
          <button className="rescue-primary" disabled={!canPrepare} onClick={() => void prepareBackup()}>{busy ? "암호화하고 있어요…" : "암호화 백업 파일 만들기"}</button>
        </section>

        <section className={`rescue-save ${prepared ? "ready" : ""}`} aria-labelledby="save-title">
          <div className="rescue-section-heading">
            <span>2</span>
            <div><h2 id="save-title">파일에 저장하기</h2><p>아이폰은 공유 화면에서 ‘파일에 저장’, Flip은 다운로드 또는 파일 앱을 선택하세요.</p></div>
          </div>
          <button className="rescue-primary" disabled={!prepared} onClick={() => void shareOrSave()}>백업 파일 저장·공유</button>
          {prepared && <p className="rescue-file-name">{prepared.file.name}</p>}
        </section>

        {(error || message) && <p className={error ? "rescue-status error" : "rescue-status"} aria-live="polite">{error || message}</p>}

        <details className="rescue-details">
          <summary>백업에 포함되는 내용</summary>
          <p>모든 아이, 수유·기저귀 기록, 수유 구간, 삭제 대기 기록, 동기화 대기 항목을 함께 보관합니다. 로그인 비밀번호나 Supabase API 키는 포함하지 않습니다.</p>
        </details>
      </section>
    </main>
  );
}
