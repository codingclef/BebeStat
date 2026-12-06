"use client";

import { extraRecordTitle, extraRecordValue } from "./ExtraRecordSheet";
import { useMemo, useState } from "react";
import type { Baby, Locale } from "@/lib/domain";
import { formatBottleFeedingDuration } from "@/lib/bottle-duration";
import { sleepKindLabel } from "@/lib/sleep-kind";
import {
  loadRevisionHistory,
  loadUnresolvedConflicts,
  revisionToUpdateEventInput,
  type RecoverableRevision,
  type RevisionHistoryRow,
} from "@/lib/revision-history";

function dateTime(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function revisionSummary(revision: RecoverableRevision, locale: Locale) {
  const extra = revision.input.extra;
  if (extra) return `${extraRecordTitle(extra.kind, locale)} · ${extraRecordValue(extra)}`;
  if (revision.kind === "SLEEP" || revision.kind === "SLEEP_KIND") {
    return revision.input.sleepKind === undefined ? (locale === "ko" ? "수면" : "睡眠") : sleepKindLabel(revision.input.sleepKind, locale);
  }
  if (revision.kind === "BREAST") {
    const seconds = revision.input.breast?.segments.reduce((sum, segment) => sum + segment.durationSeconds, 0) ?? 0;
    return locale === "ko" ? `모유 · ${Math.floor(seconds / 60)}분 ${seconds % 60}초` : `母乳・${Math.floor(seconds / 60)}分${seconds % 60}秒`;
  }
  if (revision.kind === "BOTTLE") {
    const bottle = revision.input.bottle;
    const label = bottle?.milkType === "EXPRESSED_BREAST_MILK" ? (locale === "ko" ? "유축 모유" : "搾母乳") : (locale === "ko" ? "분유" : "ミルク");
    const amount = bottle?.amountKnown
      ? `${label}${locale === "ko" ? " · " : "・"}${bottle.consumedMl ?? 0}ml`
      : `${label}${locale === "ko" ? " · 양 모름" : "・量不明"}`;
    const duration = formatBottleFeedingDuration(bottle?.durationSeconds, locale);
    return duration ? `${amount}${locale === "ko" ? " · " : "・"}${duration}` : amount;
  }
  const diaper = revision.input.diaper;
  const parts = [diaper?.hasUrine ? (locale === "ko" ? "소변" : "おしっこ") : null, diaper?.hasStool ? (locale === "ko" ? "대변" : "うんち") : null].filter(Boolean);
  return locale === "ko" ? `기저귀 · ${parts.join(" + ")}` : `おむつ・${parts.join(" + ")}`;
}

export function RevisionHistoryPanel({ scopeId, locale, babies, onRestore }: {
  scopeId: string;
  locale: Locale;
  babies: Baby[];
  onRestore: (revision: RecoverableRevision) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<RevisionHistoryRow[]>([]);
  const [conflictCount, setConflictCount] = useState(0);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const babyIds = useMemo(() => new Set(babies.map((baby) => baby.id)), [babies]);

  async function load() {
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      const [history, conflicts] = await Promise.all([
        loadRevisionHistory(scopeId, 30),
        loadUnresolvedConflicts(scopeId),
      ]);
      setRows(history);
      setConflictCount(conflicts.length);
      setLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (locale === "ko" ? "수정 이력을 불러오지 못했어요" : "変更履歴を読み込めませんでした"));
    } finally {
      setLoading(false);
    }
  }

  async function restore(row: RevisionHistoryRow, revision: RecoverableRevision) {
    setRestoringId(row.id);
    setError("");
    try {
      await onRestore(revision);
      setConfirmingId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (locale === "ko" ? "이 기록을 복원하지 못했어요" : "この記録を復元できませんでした"));
    } finally {
      setRestoringId(null);
    }
  }

  return <section className="revision-panel">
    <div className="revision-panel-heading">
      <div className="setting-copy">
        <strong>{locale === "ko" ? "수정 이력과 충돌" : "変更履歴と競合"}</strong>
        <span>{locale === "ko" ? "최근 30일의 교체된 기록을 확인하고 필요할 때 되돌릴 수 있어요." : "直近30日間に置き換えられた記録を確認し、必要な場合は戻せます。"}</span>
      </div>
      <button type="button" onClick={() => open ? setOpen(false) : void load()} aria-expanded={open}>{open ? (locale === "ko" ? "접기" : "閉じる") : (locale === "ko" ? "확인" : "確認")}</button>
    </div>
    {open && <div className="revision-panel-body">
      {loading && <p className="revision-status" role="status">{locale === "ko" ? "이력을 불러오는 중이에요" : "履歴を読み込んでいます"}</p>}
      {error && <p className="revision-error" role="alert">{error}</p>}
      {loaded && !loading && <>
        <div className={`conflict-summary${conflictCount > 0 ? " attention" : ""}`}>
          <strong>{locale === "ko" ? `미해결 충돌 ${conflictCount}건` : `未解決の競合 ${conflictCount}件`}</strong>
          <span>{conflictCount > 0
            ? (locale === "ko" ? "자동 반복 전송은 멈춘 상태예요. ‘지금 동기화’를 한 번 눌러 확인해주세요." : "自動での再送は停止しています。「今すぐ同期」を一度押して確認してください。")
            : (locale === "ko" ? "이 기기에 격리된 충돌이 없어요." : "この端末に隔離された競合はありません。")}</span>
        </div>
        {rows.length === 0 ? <p className="revision-status">{locale === "ko" ? "아직 보관된 수정 이력이 없어요." : "保存された変更履歴はまだありません。"}</p> : <ul className="revision-list">
          {rows.map((row) => {
            const revision = revisionToUpdateEventInput(row.payload);
            const canRestore = Boolean(revision && babyIds.has(revision.input.babyId));
            const confirming = confirmingId === row.id;
            return <li key={row.id}>
              <div className="revision-item-copy">
                <strong>{revision ? revisionSummary(revision, locale) : (locale === "ko" ? "이전 기록" : "以前の記録")}</strong>
                <span>{dateTime(row.editedAt, locale)} · {row.reason === "STALE_IGNORED" ? (locale === "ko" ? "다른 기기에서 밀린 수정" : "別端末から遅れて届いた変更") : (locale === "ko" ? "교체되기 전 내용" : "置き換え前の内容")}</span>
              </div>
              {!confirming ? <button type="button" disabled={!canRestore} title={!canRestore ? (locale === "ko" ? "삭제된 아이이거나 복원할 수 없는 형식이에요" : "削除済みの赤ちゃん、または復元できない形式です") : undefined} onClick={() => setConfirmingId(row.id)}>{locale === "ko" ? "이 상태로 복원" : "この状態に戻す"}</button> : <div className="revision-confirm" role="alertdialog">
                <span>{revision?.kind === "SLEEP_KIND"
                  ? (locale === "ko" ? "수면 분류를 이 값으로 바꿀까요?" : "睡眠の分類をこの値に戻しますか？")
                  : (locale === "ko" ? "현재 내용을 이 시점의 값으로 바꿀까요?" : "現在の内容をこの時点の値に戻しますか？")}</span>
                <button type="button" onClick={() => setConfirmingId(null)}>{locale === "ko" ? "취소" : "キャンセル"}</button>
                <button className="confirm" type="button" disabled={restoringId === row.id} onClick={() => revision && void restore(row, revision)}>{restoringId === row.id ? (locale === "ko" ? "복원 중" : "復元中") : (locale === "ko" ? "복원하기" : "復元する")}</button>
              </div>}
            </li>;
          })}
        </ul>}
        <button className="revision-reload" type="button" onClick={() => void load()} disabled={loading}>{locale === "ko" ? "새로 확인" : "再読み込み"}</button>
      </>}
    </div>}
  </section>;
}
