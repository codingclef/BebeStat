"use client";

import { useMemo, useState } from "react";
import type { Locale } from "@/lib/domain";
import {
  decryptLocalBackup,
  restoreLocalBackup,
  summarizeBackupBabies,
  type EncryptedLocalBackup,
  type LocalBackupPayload,
  type RestoreLocalBackupResult,
} from "@/lib/local-backup";
import { getHaruwaDatabase } from "@/lib/local-db";

function restoreError(cause: unknown, locale: Locale) {
  const code = cause instanceof Error ? cause.message : "";
  const messages: Record<string, { ko: string; ja: string }> = {
    BACKUP_FORMAT_UNSUPPORTED: { ko: "지원하지 않는 HARUWA 백업 파일이에요.", ja: "対応していないHARUWAバックアップです。" },
    BACKUP_DATA_INVALID: { ko: "백업 데이터의 연결 관계가 올바르지 않아요.", ja: "バックアップデータの関連付けが正しくありません。" },
    BACKUP_BABY_SELECTION_INVALID: { ko: "복원할 아이를 다시 선택해주세요.", ja: "復元する赤ちゃんを選び直してください。" },
    RESTORE_TARGET_NOT_EMPTY: { ko: "이미 등록된 아이나 기록이 있어 이 화면에서는 복원할 수 없어요.", ja: "すでに赤ちゃんまたは記録があるため、この画面では復元できません。" },
    RESTORE_TARGET_NOT_READY: { ko: "가족 저장공간을 준비하지 못했어요. 새로고침 후 다시 시도해주세요.", ja: "家族の保存領域を準備できませんでした。再読み込みしてお試しください。" },
  };
  return messages[code]?.[locale] ?? (locale === "ko"
    ? "파일 또는 비밀번호를 확인해주세요. 백업 파일은 변경하지 않은 원본을 사용해야 해요."
    : "ファイルまたはパスワードをご確認ください。変更していない元のバックアップを使用してください。");
}

export function BackupRestorePanel({ locale, scopeId, onRestored }: { locale: Locale; scopeId: string; onRestored: (result: RestoreLocalBackupResult) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [backup, setBackup] = useState<LocalBackupPayload | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const summaries = useMemo(() => backup ? summarizeBackupBabies(backup) : [], [backup]);

  async function inspectBackup() {
    if (!file || password.length < 8) return;
    setBusy(true);
    setError("");
    try {
      const encrypted = JSON.parse(await file.text()) as EncryptedLocalBackup;
      const decrypted = await decryptLocalBackup(encrypted, password);
      const babies = summarizeBackupBabies(decrypted);
      if (babies.length === 0) throw new Error("BACKUP_BABY_SELECTION_INVALID");
      setBackup(decrypted);
      setSelectedIds([babies[0].id]);
      setPassword("");
    } catch (cause) {
      setBackup(null);
      setSelectedIds([]);
      setError(restoreError(cause, locale));
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!backup || selectedIds.length === 0 || !confirmed) return;
    setBusy(true);
    setError("");
    try {
      const result = await restoreLocalBackup(getHaruwaDatabase(), backup, scopeId, selectedIds);
      onRestored(result);
    } catch (cause) {
      setError(restoreError(cause, locale));
      setBusy(false);
    }
  }

  return (
    <details className="backup-restore-panel">
      <summary>{locale === "ko" ? "기존 백업에서 복원" : "既存のバックアップから復元"}</summary>
      <div className="backup-restore-body">
        {!backup ? (
          <>
            <p>{locale === "ko" ? "암호화한 .haruwa-backup 파일과 만들 때 사용한 비밀번호가 필요해요." : "暗号化した .haruwa-backup ファイルと、作成時のパスワードが必要です。"}</p>
            <label><span>{locale === "ko" ? "백업 파일" : "バックアップファイル"}</span><input type="file" accept=".haruwa-backup,application/json" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setBackup(null); setError(""); }} /></label>
            <label><span>{locale === "ko" ? "백업 비밀번호" : "バックアップパスワード"}</span><input type="password" autoComplete="off" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <button type="button" className="backup-restore-action" disabled={!file || password.length < 8 || busy} onClick={() => void inspectBackup()}>{busy ? (locale === "ko" ? "확인하고 있어요…" : "確認しています…") : (locale === "ko" ? "백업 내용 확인" : "バックアップ内容を確認")}</button>
            <small>{locale === "ko" ? "이 단계에서는 파일을 서버로 보내지 않고 이 기기에서만 읽어요." : "この段階ではサーバーへ送信せず、この端末内だけで読み取ります。"}</small>
          </>
        ) : (
          <>
            <div className="backup-restore-heading"><strong>{locale === "ko" ? "복원할 아이 선택" : "復元する赤ちゃんを選択"}</strong><button type="button" onClick={() => { setBackup(null); setSelectedIds([]); setConfirmed(false); }}>{locale === "ko" ? "파일 변경" : "ファイル変更"}</button></div>
            <div className="backup-baby-list">
              {summaries.map((baby) => (
                <label key={baby.id} className={selectedIds.includes(baby.id) ? "selected" : ""}>
                  <input type="checkbox" checked={selectedIds.includes(baby.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, baby.id] : current.filter((id) => id !== baby.id))} />
                  <span><strong>{baby.displayName}</strong><small>{baby.birthDate} · {locale === "ko" ? `기록 ${baby.activeEventCount}건 (수유 ${baby.feedingCount} · 기저귀 ${baby.diaperCount})` : `記録 ${baby.activeEventCount}件（授乳 ${baby.feedingCount}・おむつ ${baby.diaperCount}）`}</small></span>
                </label>
              ))}
            </div>
            <label className="backup-restore-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>{locale === "ko" ? "선택한 아이와 기록을 새 HARUWA 가족에 저장하고 Supabase로 동기화하는 것에 동의해요." : "選択した赤ちゃんと記録を新しいHARUWA家族に保存し、Supabaseへ同期することに同意します。"}</span></label>
            <button type="button" className="backup-restore-action" disabled={selectedIds.length === 0 || !confirmed || busy} onClick={() => void restore()}>{busy ? (locale === "ko" ? "복원하고 있어요…" : "復元しています…") : (locale === "ko" ? "선택한 기록 복원" : "選択した記録を復元")}</button>
          </>
        )}
        {error && <p className="backup-restore-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}
