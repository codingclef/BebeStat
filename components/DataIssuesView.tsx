"use client";

import { useState } from "react";
import type { Baby, Locale } from "@/lib/domain";
import type { CareValidationCurrentValue, CareValidationIssue, CareValidationIssueCode } from "@/lib/care-validation";
import { ArrowLeftIcon, CheckIcon } from "./Icons";
import { formatBottleFeedingDuration } from "@/lib/bottle-duration";

const typeCopy = {
  FEEDING: { ko: "수유", ja: "授乳" },
  DIAPER: { ko: "기저귀", ja: "おむつ" },
  SLEEP: { ko: "수면", ja: "睡眠" },
  MEASUREMENT: { ko: "측정", ja: "測定" },
  GROWTH: { ko: "키·몸무게", ja: "身長・体重" },
  SUPPLEMENT: { ko: "영양제", ja: "サプリメント" },
  SOLID_FOOD: { ko: "이유식・간식", ja: "離乳食・おやつ" },
  OBSERVATION: { ko: "특이사항", ja: "特記事項" },
} as const;

const issueCopy: Record<CareValidationIssueCode, { ko: { title: string; help: string }; ja: { title: string; help: string } }> = {
  EXTRA_RECORD_INVALID: {
    ko: { title: "기록값을 확인해 주세요", help: "기록을 열어 입력값을 수정하거나 삭제해 주세요." },
    ja: { title: "記録内容を確認してください", help: "記録を開いて入力内容を修正するか、削除してください。" },
  },
  INVALID_OCCURRED_AT: {
    ko: { title: "발생 시각을 읽을 수 없어요", help: "원래 시각을 확인할 수 없어 이 기록은 삭제 후 다시 남겨야 해요." },
    ja: { title: "発生時刻を読み取れません", help: "元の時刻を確認できないため、削除して記録し直してください。" },
  },
  FUTURE_OCCURRED_AT: {
    ko: { title: "발생 시각이 현재보다 너무 미래예요", help: "실제로 기록한 날짜와 시각으로 고쳐주세요." },
    ja: { title: "発生時刻が現在より先になっています", help: "実際の日時に修正してください。" },
  },
  INVALID_INTERVAL: {
    ko: { title: "시작·종료 시각의 순서가 맞지 않아요", help: "종료 시각이 시작 시각보다 늦도록 고쳐주세요." },
    ja: { title: "開始・終了時刻の順序が正しくありません", help: "終了時刻が開始時刻より後になるよう修正してください。" },
  },
  NOTE_TOO_LONG: {
    ko: { title: "메모가 저장 가능한 길이를 넘었어요", help: "메모를 2,000자 이내로 줄여주세요." },
    ja: { title: "メモが保存可能な長さを超えています", help: "メモを2,000文字以内に短くしてください。" },
  },
  FEEDING_DETAIL_REQUIRED: {
    ko: { title: "수유의 세부 정보가 없어요", help: "수유 방식과 양 또는 구간을 복원할 수 없어, 확인 후 삭제하고 다시 기록해야 해요." },
    ja: { title: "授乳の詳細情報がありません", help: "授乳方法や量・区間を復元できないため、確認後に削除して記録し直してください。" },
  },
  BOTTLE_AMOUNT_INVALID: {
    ko: { title: "젖병 수유 정보가 올바르지 않아요", help: "먹인 내용과 실제로 먹은 양, 준비한 양을 확인해주세요." },
    ja: { title: "哺乳びん授乳の情報が正しくありません", help: "飲ませた内容と、実際に飲んだ量・用意した量を確認してください。" },
  },
  BOTTLE_DURATION_INVALID: {
    ko: { title: "젖병 수유 시간이 올바르지 않아요", help: "실제로 먹는 데 걸린 시간을 1초~6시간 범위로 고치거나 비워주세요." },
    ja: { title: "哺乳びん授乳の時間が正しくありません", help: "実際にかかった時間を1秒〜6時間の範囲に修正するか、空欄にしてください。" },
  },
  SLEEP_KIND_INVALID: {
    ko: { title: "수면 분류가 올바르지 않아요", help: "기록을 열고 저장하면 자동 분류로 돌아가요." },
    ja: { title: "睡眠の分類が正しくありません", help: "記録を開いて保存すると、自動分類に戻ります。" },
  },
  BREAST_SEGMENTS_REQUIRED: {
    ko: { title: "모유 수유 구간이 없어요", help: "왼쪽·오른쪽 수유 시간을 추가하거나 기록을 삭제해주세요." },
    ja: { title: "母乳の授乳区間がありません", help: "左右の授乳時間を追加するか、記録を削除してください。" },
  },
  BREAST_SEGMENT_INVALID: {
    ko: { title: "모유 수유 구간 시각이 맞지 않아요", help: "각 구간의 순서와 시간을 확인해주세요." },
    ja: { title: "母乳の授乳区間の時刻が正しくありません", help: "各区間の順序と時間を確認してください。" },
  },
  DIAPER_DETAIL_REQUIRED: {
    ko: { title: "기저귀의 세부 정보가 없어요", help: "소변·대변 여부를 다시 선택해주세요." },
    ja: { title: "おむつの詳細情報がありません", help: "尿・便の有無をもう一度選択してください。" },
  },
  DIAPER_SELECTION_REQUIRED: {
    ko: { title: "소변과 대변이 모두 선택되지 않았어요", help: "실제 기록에 맞게 하나 이상 선택해주세요." },
    ja: { title: "尿と便がどちらも選択されていません", help: "実際の記録に合わせて1つ以上選択してください。" },
  },
  MEASUREMENT_DETAIL_REQUIRED: {
    ko: { title: "측정값의 세부 정보가 없어요", help: "체중인지 체온인지 확인할 수 없어, 삭제 후 다시 기록해야 해요." },
    ja: { title: "測定値の詳細情報がありません", help: "体重か体温か確認できないため、削除して記録し直してください。" },
  },
  MEASUREMENT_VALUE_OUT_OF_RANGE: {
    ko: { title: "측정값이 입력 범위를 벗어났어요", help: "체중은 100~99,999g, 체온은 30.0~45.0°C 범위에서 실제 값을 확인해주세요." },
    ja: { title: "測定値が入力範囲外です", help: "体重は100〜99,999g、体温は30.0〜45.0°Cの範囲で実際の値を確認してください。" },
  },
  OBSERVATION_DETAIL_REQUIRED: {
    ko: { title: "특이사항의 내용이 없어요", help: "원래 선택한 내용을 복원할 수 없어, 삭제 후 다시 기록해야 해요." },
    ja: { title: "特記事項の内容がありません", help: "元の選択内容を復元できないため、削除して記録し直してください。" },
  },
};

function dateTimeLabel(value: string, locale: Locale) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return value;
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(timestamp));
}

function numberLabel(value: number | null, locale: Locale) {
  return value === null || !Number.isFinite(value)
    ? (locale === "ko" ? "기록 없음" : "記録なし")
    : new Intl.NumberFormat(locale === "ko" ? "ko-KR" : "ja-JP", { maximumFractionDigits: 2 }).format(value);
}

function currentValueLabel(value: CareValidationCurrentValue, locale: Locale) {
  if (value.kind === "TEXT") return value.value;
  if (value.kind === "CHARACTER_COUNT") return locale === "ko" ? `${numberLabel(value.count, locale)}자` : `${numberLabel(value.count, locale)}文字`;
  if (value.kind === "INTERVAL") {
    return locale === "ko"
      ? `시작 ${dateTimeLabel(value.startedAt, locale)} · 종료 ${value.endedAt ? dateTimeLabel(value.endedAt, locale) : "기록 없음"}`
      : `開始 ${dateTimeLabel(value.startedAt, locale)}・終了 ${value.endedAt ? dateTimeLabel(value.endedAt, locale) : "記録なし"}`;
  }
  if (value.kind === "BOTTLE") {
    const milk = value.milkType === "EXPRESSED_BREAST_MILK" ? (locale === "ko" ? "유축 모유" : "搾母乳") : value.milkType === "FORMULA" ? (locale === "ko" ? "분유" : "ミルク") : (locale === "ko" ? "구분 없음" : "種別なし");
    const consumed = value.amountKnown ? `${numberLabel(value.consumedMl, locale)}ml` : (locale === "ko" ? "양 모름" : "量不明");
    const offered = value.offeredMl === null ? (locale === "ko" ? "기록 없음" : "記録なし") : `${numberLabel(value.offeredMl, locale)}ml`;
    const duration = formatBottleFeedingDuration(value.durationSeconds, locale) ?? (value.durationSeconds === null ? (locale === "ko" ? "기록 없음" : "記録なし") : `${value.durationSeconds}${locale === "ko" ? "초" : "秒"}`);
    return locale === "ko" ? `${milk} · 먹은 양 ${consumed} · 준비한 양 ${offered} · 걸린 시간 ${duration}` : `${milk}・飲んだ量 ${consumed}・用意した量 ${offered}・かかった時間 ${duration}`;
  }
  if (value.kind === "BREAST_SEGMENT") {
    const end = value.endedAt ? dateTimeLabel(value.endedAt, locale) : (locale === "ko" ? "진행 중" : "進行中");
    return locale === "ko"
      ? `구간 ${value.sequence} · 시작 ${dateTimeLabel(value.startedAt, locale)} · 종료 ${end}`
      : `区間 ${value.sequence}・開始 ${dateTimeLabel(value.startedAt, locale)}・終了 ${end}`;
  }
  if (value.kind === "DIAPER") {
    return locale === "ko"
      ? `소변 ${value.hasUrine ? "선택" : "미선택"} · 대변 ${value.hasStool ? "선택" : "미선택"}`
      : `尿 ${value.hasUrine ? "選択" : "未選択"}・便 ${value.hasStool ? "選択" : "未選択"}`;
  }
  const unit = value.unit === "G" ? "g" : "°C";
  return `${numberLabel(value.value, locale)}${unit}`;
}

export function DataIssuesView({ locale, babies, issues, blockedCount, onBack, onOpen, onDelete }: {
  locale: Locale;
  babies: Baby[];
  issues: CareValidationIssue[];
  blockedCount: number;
  onBack: () => void;
  onOpen: (eventId: string) => void;
  onDelete: (eventId: string) => Promise<void>;
}) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const babyNames = new Map(babies.map((baby) => [baby.id, baby.displayName]));

  async function remove(eventId: string) {
    setBusyId(eventId);
    try {
      await onDelete(eventId);
      setConfirmingId(null);
    } finally {
      setBusyId(null);
    }
  }

  return <div className="screen data-issues-screen">
    <header className="data-issues-header">
      <button className="icon-button" type="button" aria-label={locale === "ko" ? "뒤로" : "戻る"} onClick={onBack}><ArrowLeftIcon /></button>
      <div><p>BebeStat</p><h1>{locale === "ko" ? "확인 필요한 기록" : "確認が必要な記録"}</h1></div>
    </header>
    <section className="data-issues-intro">
      <strong>{issues.length > 0 ? (locale === "ko" ? `${issues.length}건의 값을 확인해주세요` : `${issues.length}件の値を確認してください`) : (locale === "ko" ? "현재 값 문제는 모두 정리됐어요" : "現在、値の問題はすべて解消されています")}</strong>
      <span>{locale === "ko" ? "문제가 있는 값만 동기화에서 멈추고, 다른 기록은 계속 저장해요. 실제 기록을 확인해 수정하거나 삭제해주세요." : "問題のある値だけ同期を止め、ほかの記録は保存を続けます。実際の記録を確認して修正または削除してください。"}</span>
    </section>

    {issues.length === 0 ? <section className="data-issues-empty">
      <i><CheckIcon /></i>
      <strong>{locale === "ko" ? "확인할 값이 없어요" : "確認する値はありません"}</strong>
      <span>{blockedCount > 0 ? (locale === "ko" ? "수정된 기록의 동기화 정리만 남아 있어요. 설정에서 ‘지금 동기화’를 한 번 눌러주세요." : "修正済み記録の同期整理だけが残っています。設定で「今すぐ同期」を一度押してください。") : (locale === "ko" ? "설정으로 돌아가 동기화 상태를 확인할 수 있어요." : "設定に戻って同期状態を確認できます。")}</span>
      <button type="button" onClick={onBack}>{locale === "ko" ? "설정으로 돌아가기" : "設定に戻る"}</button>
    </section> : <div className="data-issue-list">
      {issues.map((item, index) => {
        const copy = issueCopy[item.code][locale];
        const confirming = confirmingId === item.eventId;
        return <article className="data-issue-item" key={item.eventId}>
          <div className="data-issue-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</div>
          <div className="data-issue-body">
            <div className="data-issue-meta"><span>{babyNames.get(item.babyId) ?? (locale === "ko" ? "알 수 없는 아이" : "不明な赤ちゃん")}</span><b>{typeCopy[item.eventType][locale]}</b><time>{dateTimeLabel(item.occurredAt, locale)}</time></div>
            <h2>{copy.title}</h2>
            {item.currentValue && <dl className="data-issue-value"><dt>{locale === "ko" ? "현재 저장된 값" : "現在保存されている値"}</dt><dd>{currentValueLabel(item.currentValue, locale)}</dd></dl>}
            <p>{copy.help}</p>
            {!confirming ? <div className="data-issue-actions">
              {item.repairable && <button className="primary" type="button" onClick={() => onOpen(item.eventId)}>{locale === "ko" ? "수정하기" : "修正する"}</button>}
              <button type="button" onClick={() => setConfirmingId(item.eventId)}>{locale === "ko" ? "삭제 검토" : "削除を確認"}</button>
            </div> : <div className="data-issue-delete" role="alert">
              <span>{locale === "ko" ? "이 기록을 삭제할까요? 삭제 후 30일 동안 복원할 수 있어요." : "この記録を削除しますか？削除後30日間は復元できます。"}</span>
              <div><button type="button" onClick={() => setConfirmingId(null)}>{locale === "ko" ? "취소" : "キャンセル"}</button><button type="button" disabled={busyId === item.eventId} onClick={() => void remove(item.eventId)}>{busyId === item.eventId ? (locale === "ko" ? "삭제 중" : "削除中") : (locale === "ko" ? "기록 삭제" : "記録を削除")}</button></div>
            </div>}
          </div>
        </article>;
      })}
    </div>}
  </div>;
}
