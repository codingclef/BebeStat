"use client";

import { useMemo, useState, type CSSProperties } from "react";
import type { Baby, BabySex, CareSnapshot, Locale } from "@/lib/domain";
import {
  createGrowthScale,
  downsampleGrowthRecords,
  getHeightRecords,
  getInvalidHeightRecords,
  getInvalidWeightRecords,
  getWeightRecords,
  type HeightRecord,
  type WeightRecord,
} from "@/lib/analysis-visualization";
import {
  ageMonthsAtTimestamp,
  WHO_MAX_MONTHS,
  whoReferenceAtMonth,
  whoReferenceCurve,
  type GrowthMetric,
} from "@/lib/growth-standards";
import { babyAgeLabel } from "@/lib/time";
import { ExtraRecordIcon } from "./ExtraRecordSheet";
import { ArrowLeftIcon } from "./Icons";

const copy = {
  ko: {
    entryTitle: "키·몸무게 성장 그래프",
    entryEmpty: "아직 기록이 없어요 · 키·몸무게 기록하기",
    entryHint: "WHO 표준 범위 보기",
    latestPrefix: "최근",
    back: "분석으로 돌아가기",
    title: "성장 그래프",
    weight: "몸무게",
    height: "키",
    recent30: "최근 30일",
    all: "전체",
    whoMale: "WHO 표준 · 남아",
    whoFemale: "WHO 표준 · 여아",
    whoCombined: "WHO 표준 · 남녀 통합",
    latestWeight: "최근 몸무게",
    latestHeight: "최근 키",
    addGrowth: "+ 키·몸무게 기록",
    chartTitle: "월령별 성장 곡선",
    tapPoint: "점을 누르면 상세보기",
    noWeight: "아직 몸무게 기록이 없어요",
    noHeight: "아직 키 기록이 없어요",
    emptyHelp: "키·몸무게를 기록하면 월령별 WHO 표준 범위와 함께 변화를 볼 수 있어요.",
    noRangeWeight: "최근 30일에 기록된 몸무게가 없어요. 전체 범위에서 이전 기록을 볼 수 있어요.",
    noRangeHeight: "최근 30일에 기록된 키가 없어요. 전체 범위에서 이전 기록을 볼 수 있어요.",
    invalidRecords: "입력 범위를 벗어난 기록은 차트에서 제외했어요.",
    invalidAction: "기록 확인하기",
    legendActual: "측정값",
    legendBand: "WHO 3–97%",
    legendMedian: "중앙값(50%)",
    whoRefPrefix: "WHO 참고 범위",
    whoMedianPrefix: "중앙값",
    ageMonthsUnit: "개월",
    agePrefix: "생후",
    over24Months: "생후 24개월 이후는 WHO 0~24개월 표준 범위 대신 측정값만 표시해요.",
    historyLabel: "측정 기록",
    noMemo: "메모 없음",
    disclaimer: "WHO 아동 성장 표준(0~24개월) 3~97백분위는 참고용이며, 성장 상태나 정상·비정상을 판정하지 않아요. 측정 기기, 옷, 수유 전후에 따라 값이 달라질 수 있어요.",
  },
  ja: {
    entryTitle: "身長・体重 成長グラフ",
    entryEmpty: "まだ記録がありません・身長・体重を記録",
    entryHint: "WHO標準範囲を見る",
    latestPrefix: "最新",
    back: "分析に戻る",
    title: "成長グラフ",
    weight: "体重",
    height: "身長",
    recent30: "直近30日",
    all: "すべて",
    whoMale: "WHO標準・男の子",
    whoFemale: "WHO標準・女の子",
    whoCombined: "WHO標準・男女統合",
    latestWeight: "最新の体重",
    latestHeight: "最新の身長",
    addGrowth: "+ 身長・体重を記録",
    chartTitle: "月齢別の成長曲線",
    tapPoint: "点を押すと詳細を表示",
    noWeight: "体重の記録はまだありません",
    noHeight: "身長の記録はまだありません",
    emptyHelp: "身長・体重を記録すると、月齢別のWHO標準範囲とあわせて変化を確認できます。",
    noRangeWeight: "直近30日に体重の記録はありません。すべての期間で以前の記録を確認できます。",
    noRangeHeight: "直近30日に身長の記録はありません。すべての期間で以前の記録を確認できます。",
    invalidRecords: "入力範囲外の記録はグラフから除外しました。",
    invalidAction: "記録を確認",
    legendActual: "測定値",
    legendBand: "WHO 3–97%",
    legendMedian: "中央値(50%)",
    whoRefPrefix: "WHO参考範囲",
    whoMedianPrefix: "中央値",
    ageMonthsUnit: "か月",
    agePrefix: "生後",
    over24Months: "生後24か月以降はWHO 0〜24か月標準範囲を表示せず、測定値のみ表示します。",
    historyLabel: "測定記録",
    noMemo: "メモなし",
    disclaimer: "WHO小児成長基準（0〜24か月）の3〜97パーセンタイルは参考用であり、成長状態や正常・異常を判定するものではありません。測定機器、衣服、授乳の前後で値が変わることがあります。",
  },
} as const;

type GrowthPoint = {
  eventId: string;
  occurredAt: string;
  timestamp: number;
  value: number;
  ageMonths: number;
  note: string | null;
};

function formatWeightKg(grams: number) {
  return `${(grams / 1000).toFixed(2)}kg`;
}

function formatWeightAxis(grams: number) {
  return `${(grams / 1000).toFixed(1)}kg`;
}

function formatHeightCm(mm: number) {
  return `${(mm / 10).toFixed(1)}cm`;
}

function formatHeightAxis(mm: number) {
  const cm = mm / 10;
  return Number.isInteger(cm) ? `${cm}cm` : `${cm.toFixed(1)}cm`;
}

function formatMetricValue(metric: GrowthMetric, value: number) {
  return metric === "WEIGHT" ? formatWeightKg(value) : formatHeightCm(value);
}

function formatMetricRange(metric: GrowthMetric, p3: number, p97: number, p50: number, locale: Locale) {
  const t = copy[locale];
  if (metric === "WEIGHT") {
    return `${t.whoRefPrefix} ${(p3 / 1000).toFixed(1)}–${(p97 / 1000).toFixed(1)}kg (${t.whoMedianPrefix} ${(p50 / 1000).toFixed(1)}kg)`;
  }
  return `${t.whoRefPrefix} ${(p3 / 10).toFixed(1)}–${(p97 / 10).toFixed(1)}cm (${t.whoMedianPrefix} ${(p50 / 10).toFixed(1)}cm)`;
}

function formatDate(timestamp: number, locale: Locale, withTime = false) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" as const } : {}),
  }).format(new Date(timestamp));
}

function formatAgeMonths(ageMonths: number, locale: Locale) {
  if (!Number.isFinite(ageMonths) || ageMonths < 0) return "";
  const t = copy[locale];
  const rounded = Math.max(0, Math.round(ageMonths * 10) / 10);
  return `${t.agePrefix} ${rounded.toFixed(1)}${t.ageMonthsUnit}`;
}

function whoChipLabel(sex: BabySex | null | undefined, locale: Locale) {
  const t = copy[locale];
  if (sex === "MALE") return t.whoMale;
  if (sex === "FEMALE") return t.whoFemale;
  return t.whoCombined;
}

function percent(value: number, from: number, to: number) {
  if (to <= from) return 50;
  return Math.max(0, Math.min(100, ((value - from) / (to - from)) * 100));
}

export function GrowthEntryRow({
  locale,
  latestWeight,
  latestHeight,
  onOpen,
}: {
  locale: Locale;
  latestWeight: WeightRecord | null;
  latestHeight: HeightRecord | null;
  onOpen: () => void;
}) {
  const t = copy[locale];
  const parts = [
    latestWeight ? formatWeightKg(latestWeight.valueG) : null,
    latestHeight ? formatHeightCm(latestHeight.valueMm) : null,
  ].filter(Boolean);
  const supporting = parts.length > 0
    ? `${t.latestPrefix} ${parts.join(" · ")} · ${t.entryHint}`
    : t.entryEmpty;

  return (
    <button className="growth-entry-row" type="button" onClick={onOpen}>
      <span className="growth-entry-icon" aria-hidden="true">
        <ExtraRecordIcon kind="GROWTH" />
      </span>
      <span className="growth-entry-copy">
        <strong>{t.entryTitle}</strong>
        <small>{supporting}</small>
      </span>
      <b aria-hidden="true">›</b>
    </button>
  );
}

export function GrowthChartView({
  locale,
  baby,
  snapshot,
  now,
  onBack,
  onRecordGrowth,
  onEditEvent,
}: {
  locale: Locale;
  baby: Baby;
  snapshot: CareSnapshot;
  now: number;
  onBack: () => void;
  onRecordGrowth: () => void;
  onEditEvent: (eventId: string) => void;
}) {
  const t = copy[locale];
  const [metric, setMetric] = useState<GrowthMetric>("WEIGHT");
  const [range, setRange] = useState<"30" | "ALL">("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const allWeightRecords = useMemo(() => getWeightRecords(snapshot, baby.id, now), [baby.id, now, snapshot]);
  const allHeightRecords = useMemo(() => getHeightRecords(snapshot, baby.id, now), [baby.id, now, snapshot]);
  const invalidWeightRecords = useMemo(() => getInvalidWeightRecords(snapshot, baby.id, now), [baby.id, now, snapshot]);
  const invalidHeightRecords = useMemo(() => getInvalidHeightRecords(snapshot, baby.id, now), [baby.id, now, snapshot]);

  const allPoints = useMemo<GrowthPoint[]>(() => {
    if (metric === "WEIGHT") {
      return allWeightRecords.map((record) => ({
        eventId: record.eventId,
        occurredAt: record.occurredAt,
        timestamp: record.timestamp,
        value: record.valueG,
        ageMonths: ageMonthsAtTimestamp(baby, record.timestamp),
        note: record.note,
      }));
    }
    return allHeightRecords.map((record) => ({
      eventId: record.eventId,
      occurredAt: record.occurredAt,
      timestamp: record.timestamp,
      value: record.valueMm,
      ageMonths: ageMonthsAtTimestamp(baby, record.timestamp),
      note: record.note,
    }));
  }, [allHeightRecords, allWeightRecords, baby, metric]);

  const invalidRecords = metric === "WEIGHT" ? invalidWeightRecords : invalidHeightRecords;

  const filteredPoints = useMemo(
    () => (range === "ALL" ? allPoints : allPoints.filter((point) => point.timestamp >= now - 30 * 86_400_000)),
    [allPoints, now, range],
  );

  const plottedPoints = useMemo(
    () => (range === "ALL" ? downsampleGrowthRecords(filteredPoints, 80) : filteredPoints),
    [filteredPoints, range],
  );

  const latest = allPoints.at(-1) ?? null;
  const selected = filteredPoints.find((point) => point.eventId === selectedId) ?? filteredPoints.at(-1) ?? latest;

  const { axisMinMonth, axisMaxMonth, useMonthAxis, whoCurve } = useMemo(() => {
    if (plottedPoints.length === 0) {
      return { axisMinMonth: 0, axisMaxMonth: 3, useMonthAxis: true, whoCurve: [] };
    }
    const ages = plottedPoints.map((point) => point.ageMonths).filter((age) => Number.isFinite(age));
    const minAge = ages.length > 0 ? Math.min(...ages) : 0;
    const maxAge = ages.length > 0 ? Math.max(...ages) : 0;
    const overlapsWho = maxAge >= 0 && minAge <= WHO_MAX_MONTHS;

    if (!overlapsWho) {
      return { axisMinMonth: minAge, axisMaxMonth: maxAge, useMonthAxis: false, whoCurve: [] };
    }

    let minM = Math.max(0, Math.floor(minAge));
    let maxM = Math.min(WHO_MAX_MONTHS, Math.ceil(maxAge));
    if (plottedPoints.length === 1 || maxM - minM < 1) {
      minM = Math.max(0, Math.floor(minAge - 0.5));
      maxM = Math.min(WHO_MAX_MONTHS, Math.max(minM + 2, Math.ceil(maxAge + 0.5)));
    }
    if (maxAge > WHO_MAX_MONTHS) {
      maxM = Math.ceil(maxAge);
    }

    const curve = whoReferenceCurve(metric, baby.sex, minM, Math.min(WHO_MAX_MONTHS, maxM));
    return { axisMinMonth: minM, axisMaxMonth: maxM, useMonthAxis: true, whoCurve: curve };
  }, [baby.sex, metric, plottedPoints]);

  const scale = useMemo(() => {
    if (plottedPoints.length === 0) return null;
    const refValues = whoCurve.flatMap((band) => [band.p3, band.p97]);
    const minSpan = metric === "WEIGHT" ? 500 : 40;
    return createGrowthScale(plottedPoints.map((point) => point.value), refValues, minSpan, 8);
  }, [metric, plottedPoints, whoCurve]);

  const firstTs = plottedPoints[0]?.timestamp ?? now;
  const lastTs = plottedPoints.at(-1)?.timestamp ?? now;

  const xForPoint = (point: GrowthPoint) => {
    if (useMonthAxis) {
      const clampedAge = Math.max(axisMinMonth, Math.min(axisMaxMonth, Number.isFinite(point.ageMonths) ? point.ageMonths : axisMinMonth));
      return 3 + percent(clampedAge, axisMinMonth, axisMaxMonth) * 0.94;
    }
    if (plottedPoints.length <= 1) return 50;
    return 3 + percent(point.timestamp, firstTs, lastTs) * 0.94;
  };

  const xForMonth = (month: number) => 3 + percent(month, axisMinMonth, axisMaxMonth) * 0.94;

  const yForValue = (value: number) => {
    if (!scale || scale.max <= scale.min) return 45;
    return (1 - (value - scale.min) / (scale.max - scale.min)) * 90;
  };

  const actualPolyline = plottedPoints.map((point) => `${xForPoint(point)},${yForValue(point.value)}`).join(" ");
  const medianPolyline = whoCurve.map((band) => `${xForMonth(band.ageMonths)},${yForValue(band.p50)}`).join(" ");
  const bandPolygon = whoCurve.length >= 2
    ? [
        ...whoCurve.map((band) => `${xForMonth(band.ageMonths)},${yForValue(band.p97)}`),
        ...[...whoCurve].reverse().map((band) => `${xForMonth(band.ageMonths)},${yForValue(band.p3)}`),
      ].join(" ")
    : "";

  const xAxisLabels = useMemo(() => {
    if (useMonthAxis) {
      const span = axisMaxMonth - axisMinMonth;
      const count = span <= 5 ? Math.max(2, Math.round(span) + 1) : 5;
      return Array.from({ length: count }, (_, index) => {
        const month = axisMinMonth + (span * index) / (count - 1);
        const rounded = Math.round(month * 10) / 10;
        return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}${t.ageMonthsUnit}`;
      });
    }
    if (plottedPoints.length <= 1) return plottedPoints.map((point) => formatDate(point.timestamp, locale));
    const picks = plottedPoints.length <= 4
      ? plottedPoints
      : [
          plottedPoints[0],
          plottedPoints[Math.round((plottedPoints.length - 1) / 3)],
          plottedPoints[Math.round(((plottedPoints.length - 1) * 2) / 3)],
          plottedPoints[plottedPoints.length - 1],
        ];
    return picks.map((point) => formatDate(point.timestamp, locale));
  }, [axisMaxMonth, axisMinMonth, locale, plottedPoints, t.ageMonthsUnit, useMonthAxis]);

  const selectedRef = selected ? whoReferenceAtMonth(metric, baby.sex, selected.ageMonths) : null;
  const anyOver24 = filteredPoints.some((point) => Number.isFinite(point.ageMonths) && point.ageMonths > WHO_MAX_MONTHS);

  return (
    <div className="screen growth-chart-screen">
      <header className="growth-chart-header">
        <button className="icon-button" type="button" aria-label={t.back} onClick={onBack}>
          <ArrowLeftIcon />
        </button>
        <div>
          <p>{baby.displayName} · {babyAgeLabel(baby, locale)}</p>
          <h1>{t.title}</h1>
        </div>
      </header>

      <div className="growth-metric-tabs" role="group" aria-label={locale === "ko" ? "성장 지표" : "成長指標"}>
        <button type="button" aria-pressed={metric === "WEIGHT"} onClick={() => { setMetric("WEIGHT"); setSelectedId(null); }}>
          {t.weight}
        </button>
        <button type="button" aria-pressed={metric === "HEIGHT"} onClick={() => { setMetric("HEIGHT"); setSelectedId(null); }}>
          {t.height}
        </button>
      </div>

      <div className="growth-controls-row">
        <div className="growth-range-mini" role="group" aria-label={locale === "ko" ? "조회 기간" : "表示期間"}>
          <button type="button" aria-pressed={range === "30"} onClick={() => { setRange("30"); setSelectedId(null); }}>
            {t.recent30}
          </button>
          <button type="button" aria-pressed={range === "ALL"} onClick={() => { setRange("ALL"); setSelectedId(null); }}>
            {t.all}
          </button>
        </div>
        <span className="growth-who-chip">{whoChipLabel(baby.sex, locale)}</span>
      </div>

      {invalidRecords.length > 0 && (
        <button className="growth-invalid-alert" type="button" onClick={() => onEditEvent(invalidRecords[0].eventId)}>
          <span>
            <strong>{t.invalidRecords}</strong>
            <small>{locale === "ko" ? `${invalidRecords.length}건 · 수정하거나 삭제해 주세요.` : `${invalidRecords.length}件・修正または削除してください。`}</small>
          </span>
          <b>{t.invalidAction} ›</b>
        </button>
      )}

      {!latest ? (
        <section className="growth-empty">
          <strong>{metric === "WEIGHT" ? t.noWeight : t.noHeight}</strong>
          <span>{t.emptyHelp}</span>
          <button type="button" onClick={onRecordGrowth}>{t.addGrowth}</button>
        </section>
      ) : (
        <>
          <section className="growth-latest">
            <div>
              <span>{metric === "WEIGHT" ? t.latestWeight : t.latestHeight}</span>
              <strong>{formatMetricValue(metric, latest.value)}</strong>
              <small>
                {formatDate(latest.timestamp, locale, true)}
                {formatAgeMonths(latest.ageMonths, locale) ? ` · ${formatAgeMonths(latest.ageMonths, locale)}` : ""}
              </small>
            </div>
            <button type="button" onClick={onRecordGrowth}>{t.addGrowth}</button>
          </section>

          {filteredPoints.length === 0 ? (
            <p className="growth-range-empty">{metric === "WEIGHT" ? t.noRangeWeight : t.noRangeHeight}</p>
          ) : scale && (
            <section className="growth-chart-section" aria-labelledby="growth-chart-title">
              <div className="growth-chart-card">
                <div className="analysis-section-heading">
                  <h2 id="growth-chart-title">{t.chartTitle}</h2>
                  <span>{t.tapPoint}</span>
                </div>

                <div className="growth-chart">
                  <div className="growth-y-axis" aria-hidden="true">
                    {scale.ticks.map((tick) => (
                      <span key={tick}>{metric === "WEIGHT" ? formatWeightAxis(tick) : formatHeightAxis(tick)}</span>
                    ))}
                  </div>
                  <div className="growth-plot">
                    <div className="growth-grid" aria-hidden="true">
                      {scale.ticks.map((tick) => <i key={tick} />)}
                    </div>
                    <svg
                      viewBox="0 0 100 90"
                      preserveAspectRatio="none"
                      role="img"
                      aria-label={locale === "ko"
                        ? `${metric === "WEIGHT" ? t.weight : t.height} ${filteredPoints.length}개 측정 기록 그래프`
                        : `${metric === "WEIGHT" ? t.weight : t.height} ${filteredPoints.length}件の測定グラフ`}
                    >
                      {bandPolygon && <polygon className="growth-who-band" points={bandPolygon} />}
                      {medianPolyline && <polyline className="growth-who-median" points={medianPolyline} />}
                      {plottedPoints.length >= 2 && <polyline className="growth-actual-line" points={actualPolyline} />}
                    </svg>
                    <div className="growth-point-targets">
                      {plottedPoints.map((point) => (
                        <button
                          key={point.eventId}
                          type="button"
                          aria-pressed={selected?.eventId === point.eventId}
                          style={{ "--x": `${xForPoint(point)}%`, "--y": `${(yForValue(point.value) / 90) * 100}%` } as CSSProperties}
                          aria-label={`${formatDate(point.timestamp, locale, true)} · ${formatMetricValue(metric, point.value)}`}
                          onClick={() => setSelectedId(point.eventId)}
                        />
                      ))}
                    </div>
                    <div className="growth-x-axis" aria-hidden="true">
                      {xAxisLabels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}
                    </div>
                  </div>
                </div>

                <div className="growth-legend" aria-hidden="true">
                  <span><i className="legend-actual" />{t.legendActual}</span>
                  {bandPolygon && <span><i className="legend-band" />{t.legendBand}</span>}
                  {medianPolyline && <span><i className="legend-median" />{t.legendMedian}</span>}
                </div>
              </div>

              {selected && (
                <button className="growth-selection" type="button" onClick={() => onEditEvent(selected.eventId)}>
                  <span>
                    <strong>
                      {formatDate(selected.timestamp, locale, true)}
                      {formatAgeMonths(selected.ageMonths, locale) ? ` · ${formatAgeMonths(selected.ageMonths, locale)}` : ""}
                    </strong>
                    <small>
                      {selectedRef
                        ? formatMetricRange(metric, selectedRef.p3, selectedRef.p97, selectedRef.p50, locale)
                        : (selected.note || t.noMemo)}
                    </small>
                  </span>
                  <b>{formatMetricValue(metric, selected.value)} ›</b>
                </button>
              )}
            </section>
          )}

          {anyOver24 && <p className="growth-over-24">{t.over24Months}</p>}

          <section className="growth-record-list" aria-label={t.historyLabel}>
            {[...filteredPoints].reverse().map((point) => (
              <button key={point.eventId} type="button" onClick={() => onEditEvent(point.eventId)}>
                <span>
                  <strong>
                    {formatDate(point.timestamp, locale, true)}
                    {formatAgeMonths(point.ageMonths, locale) ? ` · ${formatAgeMonths(point.ageMonths, locale)}` : ""}
                  </strong>
                  <small>{point.note || t.noMemo}</small>
                </span>
                <b>{formatMetricValue(metric, point.value)} ›</b>
              </button>
            ))}
          </section>
        </>
      )}

      <p className="growth-disclaimer">{t.disclaimer}</p>
    </div>
  );
}
