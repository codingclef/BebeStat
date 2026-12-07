"use client";

import { useMemo, useState } from "react";
import { analyzeRecent24Hours, analyzeTodaySoFar, calculateMetrics, type DataQualityReason, type MetricComparison } from "@/lib/analytics";
import { createAnalysisViewModel } from "@/lib/analysis-view-model";
import type { AnalysisRange } from "@/lib/analysis-visualization";
import type { Baby, CareEvent, CareSnapshot, Locale, ObservationCode, RecordMeasurementInput, RecordObservationInput, SleepKind, UpdateEventInput } from "@/lib/domain";
import { isMeasurementValueValid, MAX_TEMPERATURE_C, MAX_WEIGHT_G, measurementValueError, MIN_TEMPERATURE_C, MIN_WEIGHT_G } from "@/lib/measurement-validation";
import { formatBottleFeedingDuration } from "@/lib/bottle-duration";
import { completedSleepKind, hasValidSleepKind, isSleepKind, sleepKindLabel } from "@/lib/sleep-kind";
import { RECORDING_INCOMPLETE_WINDOW_MS, type RecordingIncompleteRange } from "@/lib/recording-quality";
import { babyAgeLabel, formatClock, formatDateTimeLocalLabel, formatDuration, formatSleepDuration, fromDateTimeLocal, toDateTimeLocal } from "@/lib/time";
import { DateTimeLocalField } from "./DateTimeLocalField";
import { CheckIcon, MoonIcon } from "./Icons";
import { SleepKindButtons } from "./SleepKindButtons";
import { AnalysisRangeTabs, buildVisualization, FlowTimeline, WeeklyCarePattern } from "./AnalysisVisualization";

const observationLabels: Record<ObservationCode, { ko: string; ja: string }> = {
  ALERTNESS: { ko: "깨우기 어려움", ja: "起こしにくい" },
  FEEDING_BEHAVIOR: { ko: "수유 행동이 평소와 다름", ja: "授乳の様子が普段と違う" },
  VOMITING: { ko: "구토", ja: "嘔吐" },
  SKIN: { ko: "피부색 변화", ja: "皮膚の色の変化" },
  BREATHING: { ko: "호흡이 평소와 다름", ja: "呼吸の様子が普段と違う" },
  RASH: { ko: "발진", ja: "発疹" },
  OTHER: { ko: "기타 특이사항", ja: "その他の特記事項" },
  RECORDING_INCOMPLETE: { ko: "기록 누락 표시", ja: "記録漏れの印" },
};

const qualityReasonLabels: Record<DataQualityReason, { ko: string; ja: string }> = {
  PRE_APP_WINDOW: { ko: "앱 사용 시작 전 시간이 포함됨", ja: "アプリ利用開始前の時間を含む" },
  PENDING_SYNC: { ko: "미동기화 기록 있음", ja: "未同期の記録あり" },
  UNRESOLVED_CONFLICT: { ko: "미해결 충돌 있음", ja: "未解決の競合あり" },
  RECORDING_INCOMPLETE: { ko: "최근 24시간 기록 불완전 표시 있음", ja: "直近24時間の記録漏れの印あり" },
};

export function OtherRecordSheet({ locale, baby, onClose, onMeasurement, onObservation }: {
  locale: Locale;
  baby: Baby;
  onClose: () => void;
  onMeasurement: (input: RecordMeasurementInput) => Promise<void>;
  onObservation: (input: RecordObservationInput) => Promise<void>;
}) {
  const [kind, setKind] = useState<"WEIGHT" | "TEMPERATURE" | "OBSERVATION">("WEIGHT");
  const [value, setValue] = useState("");
  const [occurredAt, setOccurredAt] = useState(() => toDateTimeLocal(new Date().toISOString()));
  const [observation, setObservation] = useState<ObservationCode>("ALERTNESS");
  const [note, setNote] = useState("");
  const [facility, setFacility] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setError("");
    try {
      if (!occurredAt) throw new Error(locale === "ko" ? "발생 시각을 선택해주세요" : "発生時刻を選択してください");
      const occurredAtIso = fromDateTimeLocal(occurredAt);
      if (new Date(occurredAtIso).getTime() > Date.now() + 300_000) throw new Error(locale === "ko" ? "현재보다 5분 넘게 미래인 시각은 저장할 수 없어요." : "現在より5分以上先の時刻は保存できません。");
      if (kind === "OBSERVATION") {
        await onObservation({ babyId: baby.id, occurredAt: occurredAtIso, code: observation, note: note || null });
      } else {
        const numeric = Number(value);
        if (!isMeasurementValueValid(kind, numeric)) throw new Error(measurementValueError(kind, locale));
        await onMeasurement({ babyId: baby.id, occurredAt: occurredAtIso, kind, value: kind === "WEIGHT" ? numeric : Math.round(numeric * 10) / 10, measuredAtFacility: facility, note: note || null });
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (locale === "ko" ? "기록하지 못했어요" : "記録できませんでした"));
    }
  }

  return <div className="entry-backdrop" onMouseDown={onClose}><section className="entry-sheet other-record-sheet" role="dialog" aria-modal="true" aria-labelledby="other-record-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}>
    <span className="entry-sheet-handle" aria-hidden="true" /><button className="entry-close" onClick={onClose}>{locale === "ko" ? "닫기" : "閉じる"}</button>
    <div className="entry-heading"><span className="entry-icon"><CheckIcon /></span><div><h2 id="other-record-title">{locale === "ko" ? "다른 기록" : "その他の記録"}</h2><p>{locale === "ko" ? `${baby.displayName}의 측정값이나 눈으로 본 사실만 기록해요.` : `${baby.displayName}の測定値や観察した事実だけを記録します。`}</p></div></div>
    <div className="record-kind-tabs" role="group">
      <button className={kind === "WEIGHT" ? "active" : ""} onClick={() => setKind("WEIGHT")}>{locale === "ko" ? "체중" : "体重"}</button>
      <button className={kind === "TEMPERATURE" ? "active" : ""} onClick={() => setKind("TEMPERATURE")}>{locale === "ko" ? "체온" : "体温"}</button>
      <button className={kind === "OBSERVATION" ? "active" : ""} onClick={() => setKind("OBSERVATION")}>{locale === "ko" ? "특이사항" : "特記事項"}</button>
    </div>
    <div className="sheet-form">
      <DateTimeLocalField label={locale === "ko" ? "발생 시각" : "発生時刻"} value={occurredAt} onChange={setOccurredAt} />
      {kind !== "OBSERVATION" ? <>
        <label><span>{kind === "WEIGHT" ? (locale === "ko" ? "체중" : "体重") : (locale === "ko" ? "체온" : "体温")}</span><span className="amount-input-wrap"><input type="number" inputMode="decimal" min={kind === "WEIGHT" ? MIN_WEIGHT_G : MIN_TEMPERATURE_C} max={kind === "WEIGHT" ? MAX_WEIGHT_G : MAX_TEMPERATURE_C} step={kind === "WEIGHT" ? "1" : "0.1"} value={value} onChange={(event) => setValue(event.target.value)} /><b>{kind === "WEIGHT" ? "g" : "°C"}</b></span></label>
        <button className={`facility-toggle${facility ? " active" : ""}`} aria-pressed={facility} onClick={() => setFacility(!facility)}><span>{facility && <CheckIcon />}</span>{locale === "ko" ? "병원에서 측정" : "医療機関で測定"}</button>
      </> : <label><span>{locale === "ko" ? "관찰한 내용" : "観察した内容"}</span><select value={observation} onChange={(event) => setObservation(event.target.value as ObservationCode)}>{Object.entries(observationLabels).filter(([code]) => code !== "RECORDING_INCOMPLETE").map(([code, labels]) => <option key={code} value={code}>{labels[locale]}</option>)}</select></label>}
      <label><span>{locale === "ko" ? "메모 · 선택" : "メモ・任意"}</span><textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} /></label>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="entry-submit" onClick={() => void save()}>{locale === "ko" ? "기록하기" : "記録する"}</button>
  </section></div>;
}

export function V02EditSheet({ locale, event, babies, snapshot, allowSleepKind, onClose, onSave, onSetSleepKind, onDelete }: {
  locale: Locale;
  event: CareEvent;
  babies: Baby[];
  snapshot: Pick<CareSnapshot, "measurementDetails" | "healthObservationItems">;
  allowSleepKind: boolean;
  onClose: () => void;
  onSave: (input: UpdateEventInput) => Promise<void>;
  onSetSleepKind: (kind: SleepKind | null) => Promise<void>;
  onDelete: (eventId: string) => Promise<void>;
}) {
  const measurement = snapshot.measurementDetails.find((item) => item.eventId === event.id);
  const observationItem = snapshot.healthObservationItems.find((item) => item.eventId === event.id);
  const incompleteObservation = observationItem?.code === "RECORDING_INCOMPLETE";
  const inferredIncompleteStart = incompleteObservation && !event.endedAt
    ? new Date(new Date(event.occurredAt).getTime() - RECORDING_INCOMPLETE_WINDOW_MS).toISOString()
    : event.occurredAt;
  const inferredIncompleteEnd = incompleteObservation && !event.endedAt ? event.occurredAt : event.endedAt;
  const [babyId, setBabyId] = useState(event.babyId);
  const [occurredAt, setOccurredAt] = useState(toDateTimeLocal(inferredIncompleteStart));
  const [endedAt, setEndedAt] = useState(inferredIncompleteEnd ? toDateTimeLocal(inferredIncompleteEnd) : "");
  const [note, setNote] = useState(event.note ?? "");
  const [original] = useState(event);
  const [sleepKindDraft, setSleepKindDraft] = useState<SleepKind | null>();
  const isSleep = original.eventType === "SLEEP";
  const editingOpenSleep = isSleep && original.endedAt === null;
  const endLabel = locale === "ko" ? "종료 시각" : "終了時刻";
  const originalEnd = original.endedAt ? toDateTimeLocal(original.endedAt) : "";
  const changedStart = occurredAt !== toDateTimeLocal(original.occurredAt);
  const changedEnd = endedAt !== originalEnd;
  const sleepTimesUnchanged = !changedStart && !changedEnd;
  const cleanNote = note.trim() || null;
  const sleepKindOnly = isSleep && sleepTimesUnchanged && babyId === original.babyId && cleanNote === (original.note?.trim() || null);
  const currentSleepKind = isSleepKind(event.sleepKind) ? event.sleepKind : null;
  const manualSleepKind = sleepKindDraft === undefined ? currentSleepKind : sleepKindDraft;
  const draftEnd = endedAt ? `${endedAt}:00+09:00` : null;
  const automaticSleepKind = isSleep && allowSleepKind ? completedSleepKind({
    occurredAt: changedStart ? `${occurredAt}:00+09:00` : (sleepKindOnly ? event : original).occurredAt,
    endedAt: changedEnd ? draftEnd : event.endedAt,
  }) : null;
  const [value, setValue] = useState(measurement?.value.toString() ?? "");
  const [facility, setFacility] = useState(measurement?.measuredAtFacility ?? false);
  const [observation, setObservation] = useState<ObservationCode>(observationItem?.code ?? "OTHER");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [error, setError] = useState("");
  const [missingSleepEnd, setMissingSleepEnd] = useState(false);

  async function save() {
    setError("");
    if (isSleep && !editingOpenSleep && !endedAt) {
      setMissingSleepEnd(true);
      return;
    }
    try {
      // The repository compares an explicit choice with the current record inside its write transaction.
      const repairKind = isSleep && !hasValidSleepKind(event);
      const kindToSave = isSleep && allowSleepKind && sleepKindDraft !== undefined ? sleepKindDraft : repairKind ? null : undefined;
      if (sleepKindOnly) {
        if (kindToSave !== undefined) await onSetSleepKind(kindToSave);
        else onClose();
        return;
      }
      const startIso = isSleep && !changedStart ? original.occurredAt : fromDateTimeLocal(occurredAt);
      const endIso = isSleep && !changedEnd ? event.endedAt : endedAt ? fromDateTimeLocal(endedAt) : null;
      const intervalEvent = event.eventType === "SLEEP" || incompleteObservation;
      if (new Date(startIso).getTime() > Date.now() + 300_000 || (endIso && new Date(endIso).getTime() > Date.now() + 300_000)) throw new Error(locale === "ko" ? "현재보다 5분 넘게 미래인 시각은 저장할 수 없어요." : "現在より5分以上先の時刻は保存できません。");
      if (intervalEvent && (!isSleep || !sleepTimesUnchanged) && (endIso ? Date.parse(endIso) <= Date.parse(startIso) : !editingOpenSleep)) throw new Error(locale === "ko" ? "종료 시각은 시작 시각보다 늦어야 해요." : "終了時刻は開始時刻より後にしてください。");
      const numeric = Number(value);
      if (measurement && !isMeasurementValueValid(measurement.kind, numeric)) throw new Error(measurementValueError(measurement.kind, locale));
      await onSave({
        eventId: event.id,
        babyId,
        occurredAt: startIso,
        endedAt: intervalEvent && (!isSleep || changedEnd) ? endIso : undefined,
        note: cleanNote,
        sleepKind: kindToSave,
        measurement: measurement ? { kind: measurement.kind, value: numeric, measuredAtFacility: facility } : undefined,
        observation: observationItem ? { code: observation, value: observationItem.value } : undefined,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (locale === "ko" ? "수정하지 못했어요." : "更新できませんでした。"));
    }
  }

  const title = incompleteObservation
    ? locale === "ko" ? "기록 누락 기간 수정" : "記録漏れの期間を編集"
    : event.eventType === "SLEEP" ? (locale === "ko" ? "수면 기록 수정" : "睡眠記録を編集") : event.eventType === "MEASUREMENT" ? (locale === "ko" ? "측정 기록 수정" : "測定記録を編集") : (locale === "ko" ? "특이사항 수정" : "特記事項を編集");
  return <div className="entry-backdrop" onMouseDown={onClose}><section className="entry-sheet edit-sheet v02-edit-sheet" role="dialog" aria-modal="true" aria-labelledby="v02-edit-title" tabIndex={-1} onMouseDown={(interaction) => interaction.stopPropagation()}>
    <span className="entry-sheet-handle" aria-hidden="true" /><button className="entry-close" onClick={onClose}>{locale === "ko" ? "닫기" : "閉じる"}</button>
    <div className="entry-heading"><span className="entry-icon"><MoonIcon /></span><div><h2 id="v02-edit-title">{title}</h2><p>{incompleteObservation ? (locale === "ko" ? "비교 기준에서 제외할 기간을 고칠 수 있어요." : "比較基準から除外する期間を変更できます。") : (locale === "ko" ? "실제 발생 시각과 기록 내용을 고칠 수 있어요." : "実際の時刻と記録内容を修正できます。")}</p></div></div>
    <div className="edit-form">
      <label><span>{locale === "ko" ? "아이" : "赤ちゃん"}</span><select value={babyId} onChange={(change) => setBabyId(change.target.value)}>{babies.map((baby) => <option key={baby.id} value={baby.id}>{baby.displayName}</option>)}</select></label>
      <DateTimeLocalField label={event.eventType === "SLEEP" || incompleteObservation ? (locale === "ko" ? "시작 시각" : "開始時刻") : (locale === "ko" ? "발생 시각" : "発生時刻")} value={occurredAt} onChange={setOccurredAt} />
      {editingOpenSleep && <div className="sleep-end-status">
        <span>{endLabel}</span>
        <span className="datetime-input-frame"><span className="datetime-input-value">
          {event.endedAt ? formatDateTimeLocalLabel(toDateTimeLocal(event.endedAt)) : locale === "ko" ? "진행 중" : "進行中"}
        </span></span>
      </div>}
      {((isSleep && !editingOpenSleep) || incompleteObservation) && <DateTimeLocalField
        label={endLabel}
        value={endedAt}
        onChange={(value) => { setEndedAt(value); setMissingSleepEnd(false); }}
        requiredLabel={isSleep ? (locale === "ko" ? "필수" : "必須") : undefined}
        error={missingSleepEnd ? (locale === "ko" ? "종료 시각을 입력해 주세요." : "終了時刻を入力してください。") : undefined}
      />}
      {isSleep && allowSleepKind && <div className="sleep-kind-field">
        <span>{locale === "ko" ? "수면 분류" : "睡眠の分類"}</span>
        <SleepKindButtons locale={locale} automatic={automaticSleepKind} manual={manualSleepKind} onSelect={setSleepKindDraft} />
      </div>}
      {measurement && <><label><span>{measurement.kind === "WEIGHT" ? (locale === "ko" ? "체중" : "体重") : (locale === "ko" ? "체온" : "体温")}</span><span className="amount-input-wrap"><input type="number" inputMode="decimal" min={measurement.kind === "WEIGHT" ? MIN_WEIGHT_G : MIN_TEMPERATURE_C} max={measurement.kind === "WEIGHT" ? MAX_WEIGHT_G : MAX_TEMPERATURE_C} step={measurement.kind === "WEIGHT" ? "1" : "0.1"} value={value} onChange={(change) => setValue(change.target.value)} /><b>{measurement.unit === "G" ? "g" : "°C"}</b></span></label><button className={`facility-toggle${facility ? " active" : ""}`} aria-pressed={facility} onClick={() => setFacility(!facility)}><span>{facility && <CheckIcon />}</span>{locale === "ko" ? "병원에서 측정" : "医療機関で測定"}</button></>}
      {observationItem && !incompleteObservation && <label><span>{locale === "ko" ? "관찰한 내용" : "観察した内容"}</span><select value={observation} onChange={(change) => setObservation(change.target.value as ObservationCode)}>{Object.entries(observationLabels).filter(([code]) => code !== "RECORDING_INCOMPLETE").map(([code, labels]) => <option key={code} value={code}>{labels[locale]}</option>)}</select></label>}
      <label><span>{locale === "ko" ? "메모 · 선택" : "メモ・任意"}</span><textarea rows={2} value={note} onChange={(change) => setNote(change.target.value)} /></label>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="entry-submit" onClick={() => void save()}>{locale === "ko" ? "수정 내용 저장" : "変更を保存"}</button>
    {!deleteConfirm ? <button className="delete-record" onClick={() => setDeleteConfirm(true)}>{locale === "ko" ? "기록 삭제" : "記録を削除"}</button> : <div className="delete-confirm"><span>{locale === "ko" ? "이 기록을 삭제할까요?" : "この記録を削除しますか？"}</span><button onClick={() => setDeleteConfirm(false)}>{locale === "ko" ? "취소" : "キャンセル"}</button><button onClick={() => void onDelete(event.id)}>{locale === "ko" ? "삭제" : "削除"}</button></div>}
  </section></div>;
}

export function AnalysisView({ locale, baby, snapshot, now, incompleteRange, onToggleIncomplete, range, onRangeChange, onEditEvent }: {
  locale: Locale;
  baby: Baby;
  snapshot: CareSnapshot;
  now: number;
  incompleteRange: RecordingIncompleteRange | null;
  onToggleIncomplete: () => Promise<void>;
  range: AnalysisRange;
  onRangeChange: (range: AnalysisRange) => void;
  onEditEvent: (eventId: string) => void;
}) {
  const analysisNow = now;
  const result = useMemo(() => range === "TODAY" ? analyzeTodaySoFar(snapshot, baby, analysisNow) : analyzeRecent24Hours(snapshot, baby, analysisNow), [analysisNow, baby, range, snapshot]);
  const visualization = useMemo(() => buildVisualization(snapshot, baby, range, analysisNow), [analysisNow, baby, range, snapshot]);
  const presentation = useMemo(() => createAnalysisViewModel(result, locale, incompleteRange), [incompleteRange, locale, result]);
  const baselineSampleLabel = range === "TODAY" && presentation.comparisonReady
    ? locale === "ko" ? "지난 같은 시간대 기록" : "過去の同じ時間帯の記録"
    : presentation.baselineSampleLabel;
  const comparisonEmptyLabel = range === "TODAY"
    ? locale === "ko" ? "지난 같은 시간대의 기록이 3일 이상 모이면 비교를 시작해요." : "過去の同じ時間帯の記録が3日以上集まると比較を始めます。"
    : presentation.comparisonEmptyLabel;
  return <div className="screen analysis-screen">
    <header className="title-header"><div><p>{baby.displayName}</p><h1>{locale === "ko" ? "분석" : "分析"}</h1></div><span className={`quality-chip ${range === "SEVEN_DAYS" ? "quality-usable" : presentation.qualityClassName}`}>{range === "SEVEN_DAYS" ? (locale === "ko" ? "7일 요약" : "7日サマリー") : presentation.qualityLabel}</span></header>
    <AnalysisRangeTabs locale={locale} value={range} onChange={onRangeChange} />
    {visualization.weeklyAverages
      ? <WeeklyCarePattern key={baby.id} locale={locale} days={visualization.days} averages={visualization.weeklyAverages} onEditEvent={onEditEvent} />
      : <FlowTimeline key={`${baby.id}:${range}`} locale={locale} visualization={visualization} onEditEvent={onEditEvent} />}
    {range !== "SEVEN_DAYS" && <section className="baseline-section">
      <div className="section-heading"><p className="eyebrow">{locale === "ko" ? "우리 아이의 최근 기록과 비교" : "最近の記録との比較"}</p>{baselineSampleLabel && <span>{baselineSampleLabel}</span>}</div>
      {!presentation.comparisonReady ? <p className="analysis-empty">{comparisonEmptyLabel}</p> : <div className="comparison-list">{result.comparisons.map((item) => <div key={item.key}><strong>{metricLabel(item.key, locale)}</strong><span>{formatMetric(item.key, item.baseline, locale)} → {formatMetric(item.key, item.current, locale)} {item.changePct === null ? "" : `(${item.changePct > 0 ? "+" : ""}${Math.round(item.changePct)}%)`}</span>{item.notable && <small>{locale === "ko" ? "최근 기록 범위를 크게 벗어났어요. 입력·누락 여부를 확인해주세요." : "最近の記録範囲から大きく外れています。入力・記録漏れをご確認ください。"}</small>}</div>)}</div>}
    </section>}
    <section className="quality-section"><div className="setting-copy"><strong>{locale === "ko" ? "최근 24시간 데이터 품질" : "直近24時間のデータ品質"}</strong><span>{result.qualityReasons.length ? result.qualityReasons.map((reason) => qualityReasonLabels[reason][locale]).join(" · ") : (locale === "ko" ? "현재 확인된 미동기화·충돌·누락 표시가 없어요." : "未同期・競合・記録漏れの印は現在ありません。")}</span></div><div className={`quality-window${presentation.incompleteActive ? " active" : ""}`}><strong>{presentation.incompleteStateLabel}</strong><span>{presentation.incompleteHelpLabel}</span></div><button className={presentation.incompleteActive ? "quality-cancel" : ""} onClick={() => void onToggleIncomplete()}>{presentation.incompleteActionLabel}</button></section>
    <p className="analysis-disclaimer">{locale === "ko" ? "이 비교는 의료 기준이나 정상·비정상 판정이 아니며, 앱에 기록된 값만 요약합니다." : "この比較は医学的な基準や正常・異常の判定ではなく、アプリに記録された値のみを要約します。"}</p>
  </div>;
}

function metricLabel(key: MetricComparison["key"], locale: Locale) {
  const labels: Record<MetricComparison["key"], { ko: string; ja: string }> = { feedingCount: { ko: "수유 횟수", ja: "授乳回数" }, urineCount: { ko: "소변 횟수", ja: "おしっこ回数" }, stoolCount: { ko: "대변 횟수", ja: "うんち回数" }, bottleMl: { ko: "젖병 섭취량", ja: "哺乳びん摂取量" }, breastfeedingSeconds: { ko: "모유 수유 시간", ja: "母乳授乳時間" }, sleepSeconds: { ko: "수면 시간", ja: "睡眠時間" } };
  return labels[key][locale];
}

function formatMetric(key: MetricComparison["key"], value: number, locale: Locale) {
  if (key === "bottleMl") return `${Math.round(value)}ml`;
  if (key === "sleepSeconds") return formatSleepDuration(value, locale);
  if (key === "breastfeedingSeconds") return formatDuration(value);
  return `${Math.round(value)}${locale === "ko" ? "회" : "回"}`;
}

export function HospitalView({ baby, snapshot, now, onBack }: { baby: Baby; snapshot: CareSnapshot; now: number; onBack: () => void }) {
  const [locale, setLocale] = useState<Locale>("ja");
  const [hours, setHours] = useState<24 | 48 | 168>(24);
  const [includeMemo, setIncludeMemo] = useState(false);
  const reportNow = now;
  const from = reportNow - hours * 3_600_000;
  const metrics = useMemo(() => calculateMetrics(snapshot, baby.id, from, reportNow), [baby.id, from, reportNow, snapshot]);
  const events = snapshot.events.filter((event) => event.babyId === baby.id && new Date(event.occurredAt).getTime() >= from && new Date(event.occurredAt).getTime() < reportNow);
  const observationMap = new Map(snapshot.healthObservationItems.map((item) => [item.eventId, item]));
  const measurementMap = new Map(snapshot.measurementDetails.map((item) => [item.eventId, item]));
  const feedingMap = new Map(snapshot.feedingDetails.map((item) => [item.eventId, item]));
  const diaperMap = new Map(snapshot.diaperDetails.map((item) => [item.eventId, item]));
  const segmentsByEvent = snapshot.feedingSegments.reduce((map, segment) => map.set(segment.eventId, [...(map.get(segment.eventId) ?? []), segment]), new Map<string, typeof snapshot.feedingSegments>());

  function exportCsv() {
    const header = ["occurred_at", "type", "value", "memo"];
    const rows = events.map((event) => [event.occurredAt, event.eventType, hospitalEventValue(event, { measurementMap, observationMap, feedingMap, diaperMap, segmentsByEvent }, locale, reportNow), includeMemo ? event.note ?? "" : ""]);
    const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `BebeStat-${baby.displayName}-${new Date(now).toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  return <div className="screen hospital-screen">
    <header className="hospital-header"><button onClick={onBack}>{locale === "ja" ? "戻る" : "뒤로"}</button><div><p>BebeStat</p><h1>{locale === "ja" ? "医療機関に見せる" : "병원에 보여주기"}</h1></div></header>
    <div className="hospital-controls"><div className="segmented-control"><button className={locale === "ja" ? "active" : ""} onClick={() => setLocale("ja")}>日本語</button><button className={locale === "ko" ? "active" : ""} onClick={() => setLocale("ko")}>한국어</button></div><div className="period-tabs">{([24, 48, 168] as const).map((value) => <button key={value} className={hours === value ? "active" : ""} onClick={() => setHours(value)}>{value === 168 ? (locale === "ja" ? "7日" : "7일") : `${value}${locale === "ja" ? "時間" : "시간"}`}</button>)}</div></div>
    <section className="hospital-identity"><span>{locale === "ja" ? "基本情報" : "기본 정보"}</span><strong>{baby.displayName} · {babyAgeLabel(baby, locale)}</strong><small>Asia/Tokyo · {new Date(now).toLocaleString(locale === "ja" ? "ja-JP" : "ko-KR")}</small></section>
    <section className="hospital-facts"><div><span>{locale === "ja" ? "授乳" : "수유"}</span><strong>{metrics.feedingCount}{locale === "ja" ? "回" : "회"}</strong><small>{locale === "ja" ? `母乳 ${metrics.breastCount}・哺乳びん ${metrics.bottleCount} / ${metrics.bottleMl}ml` : `모유 ${metrics.breastCount} · 젖병 ${metrics.bottleCount} / ${metrics.bottleMl}ml`}</small></div><div><span>{locale === "ja" ? "尿 / 便" : "소변 / 대변"}</span><strong>{metrics.urineCount} / {metrics.stoolCount}</strong></div><div><span>{locale === "ja" ? "記録された睡眠" : "기록된 수면"}</span><strong>{formatSleepDuration(metrics.sleepSeconds, locale)}</strong></div><div><span>{locale === "ja" ? "体温" : "체온"}</span><strong>{metrics.temperatureMin === null ? "—" : `${metrics.temperatureMin.toFixed(1)}–${metrics.temperatureMax?.toFixed(1)}°C`}</strong></div></section>
    <section className="hospital-timeline"><div className="section-heading"><p className="eyebrow">{locale === "ja" ? "時系列の記録" : "시간순 기록"}</p><span>{events.length}</span></div>{events.length === 0 ? <p>{locale === "ja" ? "この期間の記録はありません。" : "이 기간의 기록이 없어요."}</p> : events.map((event) => <div key={event.id}><time>{formatClock(event.occurredAt, locale)}</time><strong>{hospitalEventValue(event, { measurementMap, observationMap, feedingMap, diaperMap, segmentsByEvent }, locale, reportNow)}</strong>{includeMemo && event.note && <small>{event.note}</small>}</div>)}</section>
    <label className="memo-export-toggle"><input type="checkbox" checked={includeMemo} onChange={(event) => setIncludeMemo(event.target.checked)} />{locale === "ja" ? "自由メモを含める（原文のまま表示）" : "자유 메모 포함하기(원문 그대로 표시)"}</label>
    <div className="hospital-actions"><button onClick={exportCsv}>CSV</button><button onClick={() => window.print()}>{locale === "ja" ? "印刷 / PDF保存" : "인쇄 / PDF 저장"}</button></div>
    <p className="hospital-note">{locale === "ja" ? "アプリに記録された値です。医学的な判定ではありません。" : "앱에 기록된 값이며 의료적 판정이 아닙니다."}</p>
  </div>;
}

type HospitalMaps = {
  measurementMap: Map<string, CareSnapshot["measurementDetails"][number]>;
  observationMap: Map<string, CareSnapshot["healthObservationItems"][number]>;
  feedingMap: Map<string, CareSnapshot["feedingDetails"][number]>;
  diaperMap: Map<string, CareSnapshot["diaperDetails"][number]>;
  segmentsByEvent: Map<string, CareSnapshot["feedingSegments"]>;
};

function hospitalEventValue(event: CareEvent, maps: HospitalMaps, locale: Locale, now: number) {
  if (event.eventType === "FEEDING") {
    const feeding = maps.feedingMap.get(event.id);
    if (feeding?.method === "BOTTLE") {
      const label = feeding.milkType === "EXPRESSED_BREAST_MILK" ? (locale === "ja" ? "搾母乳" : "유축 모유") : (locale === "ja" ? "ミルク" : "분유");
      const amount = feeding.amountKnown ? `${label} ${feeding.consumedMl ?? 0}ml` : `${label}${locale === "ja" ? "・量不明" : " · 양 모름"}`;
      const duration = formatBottleFeedingDuration(feeding.durationSeconds, locale);
      return duration ? `${amount}${locale === "ja" ? "・" : " · "}${duration}` : amount;
    }
    const totals = (maps.segmentsByEvent.get(event.id) ?? []).reduce((value, segment) => {
      const seconds = Math.max(0, Math.round(((segment.endedAt ? new Date(segment.endedAt).getTime() : now) - new Date(segment.startedAt).getTime()) / 1000));
      value[segment.side] += seconds;
      return value;
    }, { LEFT: 0, RIGHT: 0 });
    return locale === "ja" ? `母乳・左 ${Math.floor(totals.LEFT / 60)}分 / 右 ${Math.floor(totals.RIGHT / 60)}分` : `모유 · 왼쪽 ${Math.floor(totals.LEFT / 60)}분 / 오른쪽 ${Math.floor(totals.RIGHT / 60)}분`;
  }
  if (event.eventType === "DIAPER") {
    const diaper = maps.diaperMap.get(event.id);
    return [diaper?.hasUrine ? (locale === "ja" ? "尿" : "소변") : null, diaper?.hasStool ? (locale === "ja" ? "便" : "대변") : null].filter(Boolean).join(" + ") || (locale === "ja" ? "おむつ" : "기저귀");
  }
  if (event.eventType === "SLEEP") {
    const seconds = Math.max(0, ((event.endedAt ? Date.parse(event.endedAt) : now) - Date.parse(event.occurredAt)) / 1000);
    const kind = completedSleepKind(event);
    const label = kind ? sleepKindLabel(kind, locale) : locale === "ja" ? "睡眠" : "수면";
    return `${label} ${formatSleepDuration(seconds, locale)}`;
  }
  const measurement = maps.measurementMap.get(event.id);
  if (measurement) return measurement.kind === "WEIGHT" ? `${locale === "ja" ? "体重" : "체중"} ${measurement.value}g` : `${locale === "ja" ? "体温" : "체온"} ${measurement.value.toFixed(1)}°C`;
  const observation = maps.observationMap.get(event.id);
  return observation ? observationLabels[observation.code][locale] : (locale === "ja" ? "記録" : "기록");
}
