"use client";

import { extraRecordTitle, extraRecordValue } from "./ExtraRecordSheet";
import { useMemo, useState } from "react";
import type { Locale } from "@/lib/domain";
import {
  analyzeLocalBackupMerge,
  buildMergedLocalBackup,
  decryptLocalBackup,
  restoreLocalBackup,
  type BackupMergeDecision,
  type BackupMergeDuplicateCandidate,
  type BackupMergePreview,
  type EncryptedLocalBackup,
  type LocalBackupSource,
  type RestoreLocalBackupResult,
} from "@/lib/local-backup";
import { getBebeStatDatabase } from "@/lib/device-database";
import { formatBottleFeedingDuration } from "@/lib/bottle-duration";

type SelectedBackupFile = { id: string; file: File };

function restoreError(cause: unknown, locale: Locale) {
  const code = cause instanceof Error ? cause.message : "";
  const messages: Record<string, { ko: string; ja: string }> = {
    BACKUP_FORMAT_UNSUPPORTED: { ko: "지원하지 않는 BebeStat 백업 파일이에요.", ja: "対応していないBebeStatバックアップです。" },
    BACKUP_DATA_INVALID: { ko: "백업 데이터의 연결 관계가 올바르지 않아요.", ja: "バックアップデータの関連付けが正しくありません。" },
    BACKUP_BABY_SELECTION_INVALID: { ko: "복원할 아이를 다시 선택해주세요.", ja: "復元する赤ちゃんを選び直してください。" },
    BACKUP_DUPLICATE_DECISION_REQUIRED: { ko: "중복 가능성이 있는 기록을 모두 확인해주세요.", ja: "重複の可能性がある記録をすべて確認してください。" },
    RESTORE_TARGET_NOT_EMPTY: { ko: "이미 등록된 아이나 기록이 있어 이 화면에서는 복원할 수 없어요.", ja: "すでに赤ちゃんまたは記録があるため、この画面では復元できません。" },
    RESTORE_TARGET_NOT_READY: { ko: "가족 저장공간을 준비하지 못했어요. 새로고침 후 다시 시도해주세요.", ja: "家族の保存領域を準備できませんでした。再読み込みしてお試しください。" },
  };
  return messages[code]?.[locale] ?? (locale === "ko"
    ? "파일 또는 비밀번호를 확인해주세요. 백업 파일은 변경하지 않은 원본을 사용해야 해요."
    : "ファイルまたはパスワードをご確認ください。変更していない元のバックアップを使用してください。");
}

function duplicateLabel(candidate: BackupMergeDuplicateCandidate, locale: Locale) {
  const extra = candidate.extra;
  if (extra) return `${extraRecordTitle(extra.kind, locale)} · ${extraRecordValue(extra)}`;
  if (candidate.kind === "BOTTLE") {
    const label = candidate.bottleMilkType === "EXPRESSED_BREAST_MILK" ? (locale === "ko" ? "유축 모유" : "搾母乳") : (locale === "ko" ? "분유" : "ミルク");
    const amount = !candidate.bottleAmountKnown
      ? `${label}${locale === "ko" ? " · 양 모름" : "・量不明"}`
      : `${label}${locale === "ko" ? " · " : "・"}${candidate.bottleMl ?? 0}ml`;
    const duration = formatBottleFeedingDuration(candidate.bottleDurationSeconds, locale);
    return duration ? `${amount}${locale === "ko" ? " · " : "・"}${duration}` : amount;
  }
  if (candidate.kind === "DIAPER") {
    const parts = [candidate.hasUrine ? (locale === "ko" ? "소변" : "おしっこ") : null, candidate.hasStool ? (locale === "ko" ? "대변" : "うんち") : null].filter(Boolean);
    return locale === "ko" ? `기저귀 · ${parts.join(" + ")}` : `おむつ・${parts.join(" + ")}`;
  }
  const minutes = Math.floor((candidate.breastSeconds ?? 0) / 60);
  const seconds = (candidate.breastSeconds ?? 0) % 60;
  return locale === "ko" ? `모유 · ${minutes}분 ${seconds}초` : `母乳・${minutes}分${seconds}秒`;
}

function backupTime(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function BackupRestorePanel({ locale, scopeId, onRestored }: { locale: Locale; scopeId: string; onRestored: (result: RestoreLocalBackupResult) => void }) {
  const [files, setFiles] = useState<SelectedBackupFile[]>([]);
  const [samePassword, setSamePassword] = useState(true);
  const [commonPassword, setCommonPassword] = useState("");
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<BackupMergePreview | null>(null);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [decisions, setDecisions] = useState<Record<string, BackupMergeDecision>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canInspect = files.length > 0 && files.every((item) => (samePassword ? commonPassword : passwords[item.id] ?? "").length >= 8) && !busy;
  const relevantCandidates = useMemo(() => preview?.duplicateCandidates.filter((candidate) => selectedGroupIds.includes(candidate.babyGroupId)) ?? [], [preview, selectedGroupIds]);
  const decisionsComplete = relevantCandidates.every((candidate) => Boolean(decisions[candidate.id]));
  const mergedActiveCount = useMemo(() => {
    if (!preview) return 0;
    const base = preview.babyGroups.filter((group) => selectedGroupIds.includes(group.id)).reduce((total, group) => total + group.activeEventCount, 0);
    return relevantCandidates.reduce((total, candidate) => total - (decisions[candidate.id] === "MERGE" ? candidate.eventIds.length - 1 : 0), base);
  }, [decisions, preview, relevantCandidates, selectedGroupIds]);

  function selectFiles(fileList: FileList | null) {
    const next = Array.from(fileList ?? []).map((file, index) => ({ id: `${file.name}:${file.size}:${file.lastModified}:${index}`, file }));
    setFiles(next);
    setPasswords({});
    setPreview(null);
    setSelectedGroupIds([]);
    setDecisions({});
    setConfirmed(false);
    setError("");
  }

  async function inspectBackups() {
    if (!canInspect) return;
    setBusy(true);
    setError("");
    try {
      const sources: LocalBackupSource[] = [];
      for (const item of files) {
        try {
          const encrypted = JSON.parse(await item.file.text()) as EncryptedLocalBackup;
          const password = samePassword ? commonPassword : passwords[item.id];
          sources.push({ id: item.id, label: item.file.name, backup: await decryptLocalBackup(encrypted, password) });
        } catch {
          throw new Error(`BACKUP_FILE_FAILED:${item.file.name}`);
        }
      }
      const analyzed = analyzeLocalBackupMerge(sources);
      setPreview(analyzed);
      const recordedGroups = analyzed.babyGroups.filter((group) => group.activeEventCount > 0).map((group) => group.id);
      setSelectedGroupIds(recordedGroups.length > 0 ? recordedGroups : analyzed.babyGroups.slice(0, 1).map((group) => group.id));
      setDecisions({});
      setCommonPassword("");
      setPasswords({});
      setConfirmed(false);
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "";
      if (code.startsWith("BACKUP_FILE_FAILED:")) {
        const fileName = code.slice("BACKUP_FILE_FAILED:".length);
        setError(locale === "ko" ? `${fileName}을 열지 못했어요. 이 파일의 비밀번호를 확인해주세요.` : `${fileName}を開けませんでした。このファイルのパスワードをご確認ください。`);
      } else {
        setError(restoreError(cause, locale));
      }
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!preview || selectedGroupIds.length === 0 || !decisionsComplete || !confirmed) return;
    setBusy(true);
    setError("");
    try {
      const merged = buildMergedLocalBackup(preview, selectedGroupIds, decisions);
      const result = await restoreLocalBackup(await getBebeStatDatabase(), merged, scopeId, merged.tables.babies.map((baby) => baby.id));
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
        {!preview ? (
          <>
            <div className="backup-restore-intro"><strong>{locale === "ko" ? "부모 두 기기의 백업을 함께 선택하세요" : "保護者2台のバックアップを一緒に選択"}</strong><p>{locale === "ko" ? "한 파일만 선택해도 되고, 여러 파일은 이 기기에서 먼저 비교해요." : "1ファイルだけでも、複数ファイルでも、この端末内で先に比較します。"}</p></div>
            <label className="backup-file-picker"><span>{locale === "ko" ? "백업 파일 · 여러 개 선택 가능" : "バックアップファイル・複数選択可"}</span><input type="file" multiple accept=".bebestat-backup,.haruwa-backup,application/json" onChange={(event) => selectFiles(event.target.files)} /></label>
            {files.length > 0 && <div className="backup-source-list" aria-label={locale === "ko" ? "선택한 백업" : "選択したバックアップ"}>{files.map((item, index) => <div key={item.id}><i>{index + 1}</i><span><strong>{item.file.name}</strong><small>{Math.max(1, Math.round(item.file.size / 1024))}KB</small></span></div>)}</div>}
            {files.length > 1 && <label className="backup-password-mode"><input type="checkbox" checked={samePassword} onChange={(event) => setSamePassword(event.target.checked)} /><span>{locale === "ko" ? "모든 파일에 같은 비밀번호를 사용했어요" : "すべて同じパスワードを使用しました"}</span></label>}
            {files.length > 0 && (samePassword || files.length === 1 ? (
              <label><span>{locale === "ko" ? "백업 비밀번호" : "バックアップパスワード"}</span><input type="password" autoComplete="off" minLength={8} value={commonPassword} onChange={(event) => setCommonPassword(event.target.value)} /></label>
            ) : (
              <div className="backup-password-list">{files.map((item) => <label key={item.id}><span>{item.file.name}</span><input type="password" autoComplete="off" minLength={8} value={passwords[item.id] ?? ""} onChange={(event) => setPasswords((current) => ({ ...current, [item.id]: event.target.value }))} /></label>)}</div>
            ))}
            <button type="button" className="backup-restore-action" disabled={!canInspect} onClick={() => void inspectBackups()}>{busy ? (locale === "ko" ? "백업을 비교하고 있어요…" : "バックアップを比較しています…") : (locale === "ko" ? `${files.length || ""}개 백업 비교하기`.trim() : `${files.length || ""}件のバックアップを比較`.trim())}</button>
            <small>{locale === "ko" ? "비교 단계에서는 이름과 건강 기록을 서버로 보내지 않아요." : "比較段階では氏名や健康記録をサーバーへ送信しません。"}</small>
          </>
        ) : (
          <>
            <div className="backup-restore-heading"><div><strong>{locale === "ko" ? "병합 결과 미리보기" : "統合結果のプレビュー"}</strong><small>{locale === "ko" ? `${preview.sources.length}개 파일을 기기 안에서 확인했어요` : `${preview.sources.length}ファイルを端末内で確認しました`}</small></div><button type="button" onClick={() => { setPreview(null); setSelectedGroupIds([]); setDecisions({}); setConfirmed(false); }}>{locale === "ko" ? "파일 변경" : "ファイル変更"}</button></div>
            <dl className="backup-merge-stats"><div><dt>{locale === "ko" ? "원본 기록" : "元の記録"}</dt><dd>{preview.inputActiveEventCount}</dd></div><div><dt>{locale === "ko" ? "UUID 중복" : "UUID重複"}</dt><dd>−{preview.exactDuplicateEventCount}</dd></div><div><dt>{locale === "ko" ? "복원 예정" : "復元予定"}</dt><dd>{mergedActiveCount}</dd></div></dl>
            <section className="backup-merge-section" aria-labelledby="restore-babies-title"><div className="backup-merge-section-title"><strong id="restore-babies-title">{locale === "ko" ? "복원할 아이" : "復元する赤ちゃん"}</strong><small>{locale === "ko" ? "이름과 출생일이 같으면 같은 아이 후보로 묶었어요" : "名前と生年月日が同じ場合は同じ赤ちゃん候補としてまとめました"}</small></div><div className="backup-baby-list">{preview.babyGroups.map((baby) => <label key={baby.id} className={selectedGroupIds.includes(baby.id) ? "selected" : ""}><input type="checkbox" checked={selectedGroupIds.includes(baby.id)} onChange={(event) => { setSelectedGroupIds((current) => event.target.checked ? [...current, baby.id] : current.filter((id) => id !== baby.id)); setConfirmed(false); }} /><span><strong>{baby.displayName}</strong><small>{baby.birthDate} · {locale === "ko" ? `고유 기록 ${baby.activeEventCount}건` : `固有記録 ${baby.activeEventCount}件`}</small>{baby.babyIds.length > 1 && <em>{locale === "ko" ? `아이 ID ${baby.babyIds.length}개를 하나로 묶음` : `${baby.babyIds.length}件の赤ちゃんIDを1つに統合`}</em>}</span></label>)}</div></section>
            <section className="backup-merge-section" aria-labelledby="duplicates-title"><div className="backup-merge-section-title"><strong id="duplicates-title">{locale === "ko" ? "중복 가능성 확인" : "重複の可能性を確認"}</strong><small>{relevantCandidates.length === 0 ? (locale === "ko" ? "추가로 판단할 기록이 없어요" : "追加確認が必要な記録はありません") : (locale === "ko" ? `${relevantCandidates.length}개 항목을 직접 선택해주세요` : `${relevantCandidates.length}件を選択してください`)}</small></div>{relevantCandidates.length > 0 && <div className="backup-duplicate-list">{relevantCandidates.map((candidate) => <article key={candidate.id}><div className="backup-duplicate-copy"><time>{backupTime(candidate.occurredAt, locale)}</time><strong>{duplicateLabel(candidate, locale)}</strong><small>{locale === "ko" ? `${candidate.eventIds.length}건 · ${candidate.sourceLabels.length}개 백업에서 발견` : `${candidate.eventIds.length}件・${candidate.sourceLabels.length}バックアップで検出`}</small></div><div className="backup-duplicate-choice"><label className={decisions[candidate.id] === "MERGE" ? "selected" : ""}><input type="radio" name={candidate.id} checked={decisions[candidate.id] === "MERGE"} onChange={() => { setDecisions((current) => ({ ...current, [candidate.id]: "MERGE" })); setConfirmed(false); }} /><span>{locale === "ko" ? "한 건으로 합치기" : "1件に統合"}</span></label><label className={decisions[candidate.id] === "KEEP" ? "selected" : ""}><input type="radio" name={candidate.id} checked={decisions[candidate.id] === "KEEP"} onChange={() => { setDecisions((current) => ({ ...current, [candidate.id]: "KEEP" })); setConfirmed(false); }} /><span>{locale === "ko" ? "모두 유지" : "すべて保持"}</span></label></div></article>)}</div>}</section>
            <label className="backup-restore-confirm"><input type="checkbox" checked={confirmed} disabled={selectedGroupIds.length === 0 || !decisionsComplete} onChange={(event) => setConfirmed(event.target.checked)} /><span>{locale === "ko" ? `선택한 아이와 기록 ${mergedActiveCount}건을 새 BebeStat 가족에 저장하고 Supabase로 동기화하는 것에 동의해요.` : `選択した赤ちゃんと記録${mergedActiveCount}件を新しいBebeStat家族に保存し、Supabaseへ同期することに同意します。`}</span></label>
            <button type="button" className="backup-restore-action" disabled={selectedGroupIds.length === 0 || !decisionsComplete || !confirmed || busy} onClick={() => void restore()}>{busy ? (locale === "ko" ? "복원하고 있어요…" : "復元しています…") : (locale === "ko" ? "검토한 결과로 복원" : "確認した結果で復元")}</button>
          </>
        )}
        {error && <p className="backup-restore-error" role="alert">{error}</p>}
      </div>
    </details>
  );
}
