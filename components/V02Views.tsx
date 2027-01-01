"use client";

import { useMemo, useState } from "react";
import { analyzeRecent24Hours, analyzeTodaySoFar, type DataQualityReason, type MetricComparison } from "@/lib/analytics";
import { createAnalysisViewModel } from "@/lib/analysis-view-model";
import { getHeightRecords, getWeightRecords, type AnalysisRange } from "@/lib/analysis-visualization";
import type { Baby, CareEvent, CareSnapshot, Locale, ObservationCode, RecordMeasurementInput, RecordObservationInput, SleepKind, UpdateEventInput } from "@/lib/domain";
import { isMeasurementValueValid, MAX_TEMPERATURE_C, MAX_WEIGHT_G, measurementValueError, MIN_TEMPERATURE_C, MIN_WEIGHT_G } from "@/lib/measurement-validation";
import { completedSleepKind, hasValidSleepKind, isSleepKind } from "@/lib/sleep-kind";
import { RECORDING_INCOMPLETE_WINDOW_MS, type RecordingIncompleteRange } from "@/lib/recording-quality";
import { formatDateTimeLocalLabel, formatDuration, formatSleepDuration, fromDateTimeLocal, toDateTimeLocal } from "@/lib/time";
import { DateTimeLocalField } from "./DateTimeLocalField";
import { CheckIcon, MoonIcon } from "./Icons";
import { SleepKindButtons } from "./SleepKindButtons";
import { AnalysisRangeTabs, buildVisualization, FlowTimeline, WeeklyCarePattern, type WeekNavigation } from "./AnalysisVisualization";
import { GrowthEntryRow } from "./GrowthChartView";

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

export function AnalysisView({ locale, baby, snapshot, chartSnapshot, week, now, incompleteRange, onToggleIncomplete, range, onRangeChange, onEditEvent, onOpenGrowth }: {
  locale: Locale;
  baby: Baby;
  snapshot: CareSnapshot;
  now: number;
  incompleteRange: RecordingIncompleteRange | null;
  onToggleIncomplete: () => Promise<void>;
  chartSnapshot: CareSnapshot;
  week: WeekNavigation;
  range: AnalysisRange;
  onRangeChange: (range: AnalysisRange) => void;
  onEditEvent: (eventId: string) => void;
  onOpenGrowth: () => void;
}) {
  const analysisNow = now;
  const result = useMemo(() => range === "TODAY" ? analyzeTodaySoFar(snapshot, baby, analysisNow) : analyzeRecent24Hours(snapshot, baby, analysisNow), [analysisNow, baby, range, snapshot]);
  const visualization = useMemo(() => buildVisualization(chartSnapshot, baby, range, analysisNow, week.weeksBack), [analysisNow, baby, range, chartSnapshot, week.weeksBack]);
  const latestWeight = useMemo(() => getWeightRecords(snapshot, baby.id, analysisNow).at(-1) ?? null, [analysisNow, baby.id, snapshot]);
  const latestHeight = useMemo(() => getHeightRecords(snapshot, baby.id, analysisNow).at(-1) ?? null, [analysisNow, baby.id, snapshot]);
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
      ? <WeeklyCarePattern key={baby.id} week={week} locale={locale} days={visualization.days} averages={visualization.weeklyAverages} onEditEvent={onEditEvent} />
      : <FlowTimeline key={`${baby.id}:${range}`} locale={locale} visualization={visualization} onEditEvent={onEditEvent} />}
    {range !== "SEVEN_DAYS" && <section className="baseline-section">
      <div className="section-heading"><p className="eyebrow">{locale === "ko" ? "우리 아이의 최근 기록과 비교" : "最近の記録との比較"}</p>{baselineSampleLabel && <span>{baselineSampleLabel}</span>}</div>
      {!presentation.comparisonReady ? <p className="analysis-empty">{comparisonEmptyLabel}</p> : <div className="comparison-list">{result.comparisons.map((item) => <div key={item.key}><strong>{metricLabel(item.key, locale)}</strong><span>{formatMetric(item.key, item.baseline, locale)} → {formatMetric(item.key, item.current, locale)} {item.changePct === null ? "" : `(${item.changePct > 0 ? "+" : ""}${Math.round(item.changePct)}%)`}</span>{item.notable && <small>{locale === "ko" ? "최근 기록 범위를 크게 벗어났어요. 입력·누락 여부를 확인해주세요." : "最近の記録範囲から大きく外れています。入力・記録漏れをご確認ください。"}</small>}</div>)}</div>}
    </section>}
    <section className="growth-entry-section">
      <div className="section-heading"><p className="eyebrow">{locale === "ko" ? "성장 기록" : "成長の記録"}</p></div>
      <GrowthEntryRow locale={locale} latestWeight={latestWeight} latestHeight={latestHeight} onOpen={onOpenGrowth} />
    </section>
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
