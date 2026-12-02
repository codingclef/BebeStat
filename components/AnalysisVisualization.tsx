"use client";

import { useMemo, useState, type CSSProperties } from "react";
import type { Baby, CareSnapshot, Locale } from "@/lib/domain";
import {
  createAnalysisVisualization,
  createWeightScale,
  getInvalidWeightRecords,
  getWeightRecords,
  type AnalysisDay,
  type AnalysisRange,
  type AnalysisVisualization,
  type WeightRecord,
  type WeeklyAverages,
} from "@/lib/analysis-visualization";
import { TOKYO_DAY_MS } from "@/lib/time";
import { ArrowLeftIcon } from "./Icons";

const copy = {
  ko: {
    today: "오늘", recent24: "최근 24시간", sevenDays: "7일", weightChange: "체중 변화",
    addWeight: "아직 기록이 없어요 · 체중 기록하기", latest: "최근", homeMeasure: "가정 측정", facilityMeasure: "병원 측정",
    flow: "오늘의 흐름", rollingFlow: "최근 24시간의 흐름", tapDetail: "기록을 누르면 상세보기",
    feeding: "수유", sleep: "수면", diaper: "기저귀", breast: "모유", bottle: "젖병", formula: "분유", expressedMilk: "유축 모유", stoolIncluded: "대변 포함",
    sevenTitle: "7일간의 변화", sevenHelp: "막대나 점을 누르면 정확한 값 표시", feedingCount: "수유 횟수",
    diaperCount: "기저귀", recordedSleep: "기록된 수면", urine: "소변", stool: "대변", average: "완료일 평균",
    inProgress: "진행 중", incomplete: "기록 누락 표시", beforeUse: "앱 사용 전", appStartDay: "앱 사용 시작일", back: "분석으로 돌아가기",
    recent30: "최근 30일", all: "전체", latestWeight: "최근 체중", measuredRecords: "측정 기록",
    tapPoint: "점을 누르면 상세보기", recordWeight: "체중 기록하기", noWeight: "아직 체중 기록이 없어요",
    noWeightHelp: "측정한 값을 남기면 두 번째 기록부터 변화를 선으로 확인할 수 있어요.", oneWeight: "기록이 하나라 아직 변화선을 그리지 않아요.",
    noRangeWeight: "최근 30일에 기록된 체중이 없어요. 전체 범위에서 이전 기록을 볼 수 있어요.",
    invalidWeight: "입력 범위를 벗어난 체중 기록은 차트에서 제외했어요.", invalidWeightAction: "기록 확인하기",
    disclaimer: "측정 기기, 옷, 수유 전후에 따라 값이 달라질 수 있어요. HARUWA는 입력한 체중의 변화만 보여주며 성장 상태를 판정하지 않아요.",
    weeklyPattern: "주간 생활 패턴", weeklyAverage: "7일 평균", awake: "깨어 있는 시간", feedingGap: "수유 기록 간격",
    awakeHelp: "한 번 깬 뒤 다시 잠들기까지의 평균이에요.", recordsHelp: "기록을 빠뜨리면 간격이 길게 계산될 수 있어요.",
    patternDate: "상세 날짜", feedingStart: "수유 시작", future: "현재 이후", incompleteRange: "누락 구간", missingDay: "누락",
    noRecords: "기록 없음", noSleep: "수면 기록 없음", noFeeding: "수유 기록 없음", noPrevious: "앞선 수유 기록 없음",
    duringSleep: "수면 진행 중", duringFeeding: "수유 진행 중", previousDay: "전날", lessThanMinute: "1분 미만",
    gapIncomplete: "사이에 기록 누락 표시가 있어요.", gapEmptyDay: "사이에 수유 기록이 없는 날이 있어요.", sameStart: "시작 시각이 같아요.",
    noSleepSample: "집계할 수면 기록이 없어요.", noGapSample: "집계할 간격이 없어요.", awakeSamples: "깨어 있던 구간", feedingSamples: "수유 간격",
    dailyRecords: "날짜별 기록", sleepRecords: "수면 기록", sleepTotal: "합계", feedingRecords: "수유 기록", feedingStartTime: "수유 시작 시각",
    previousFeedingStart: "이전 수유 시작", previousFeedingGap: "이전 수유와의 간격", feedingGapHelp: "이전 수유 시작부터 이번 수유 시작까지의 시간이에요.",
    patternDescription: "도쿄 시각 기준 7일 기록. 세로 막대는 수면, 가로선은 수유 시작입니다. 날짜 선택에서 각 기록을 확인할 수 있어요.",
  },
  ja: {
    today: "今日", recent24: "直近24時間", sevenDays: "7日", weightChange: "体重の変化",
    addWeight: "まだ記録がありません・体重を記録", latest: "最新", homeMeasure: "家庭で測定", facilityMeasure: "医療機関で測定",
    flow: "今日の流れ", rollingFlow: "直近24時間の流れ", tapDetail: "記録を押すと詳細を表示",
    feeding: "授乳", sleep: "睡眠", diaper: "おむつ", breast: "母乳", bottle: "哺乳びん", formula: "ミルク", expressedMilk: "搾母乳", stoolIncluded: "うんちを含む",
    sevenTitle: "7日間の変化", sevenHelp: "棒や点を押すと正確な値を表示", feedingCount: "授乳回数",
    diaperCount: "おむつ", recordedSleep: "記録された睡眠", urine: "おしっこ", stool: "うんち", average: "完了日の平均",
    inProgress: "進行中", incomplete: "記録漏れの印", beforeUse: "利用開始前", appStartDay: "利用開始日", back: "分析に戻る",
    recent30: "直近30日", all: "すべて", latestWeight: "最新の体重", measuredRecords: "測定記録",
    tapPoint: "点を押すと詳細を表示", recordWeight: "体重を記録", noWeight: "体重の記録はまだありません",
    noWeightHelp: "測定値を記録すると、2件目から変化を線で確認できます。", oneWeight: "記録が1件のため、変化の線はまだ表示しません。",
    noRangeWeight: "直近30日に体重の記録はありません。すべての期間で以前の記録を確認できます。",
    invalidWeight: "入力範囲外の体重記録はグラフから除外しました。", invalidWeightAction: "記録を確認",
    disclaimer: "測定機器、衣服、授乳の前後で値が変わることがあります。HARUWAは入力した体重の変化だけを表示し、成長状態を判定しません。",
    weeklyPattern: "週間生活パターン", weeklyAverage: "7日間の平均", awake: "起きている時間", feedingGap: "授乳記録の間隔",
    awakeHelp: "起きてから次に眠るまでの平均です。", recordsHelp: "記録漏れがあると、間隔が長く計算されることがあります。",
    patternDate: "詳細の日付", feedingStart: "授乳開始", future: "現在より後", incompleteRange: "記録漏れの範囲", missingDay: "漏れ",
    noRecords: "記録なし", noSleep: "睡眠記録なし", noFeeding: "授乳記録なし", noPrevious: "前の授乳記録なし",
    duringSleep: "睡眠中", duringFeeding: "授乳中", previousDay: "前日", lessThanMinute: "1分未満",
    gapIncomplete: "この間に記録漏れの印があります。", gapEmptyDay: "この間に授乳記録のない日があります。", sameStart: "開始時刻が同じです。",
    noSleepSample: "集計できる睡眠記録がありません。", noGapSample: "集計できる間隔がありません。", awakeSamples: "起きていた区間", feedingSamples: "授乳間隔",
    dailyRecords: "日付ごとの記録", sleepRecords: "睡眠記録", sleepTotal: "合計", feedingRecords: "授乳記録", feedingStartTime: "授乳の開始時刻",
    previousFeedingStart: "前回の授乳開始", previousFeedingGap: "前回からの間隔", feedingGapHelp: "前回の授乳を始めてから、今回の授乳を始めるまでの時間です。",
    patternDescription: "東京時間での7日間の記録。縦棒は睡眠、横線は授乳開始です。日付を選ぶと記録の詳細を確認できます。",
  },
} as const;

function formatHoursMinutes(seconds: number, locale: Locale) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (locale === "ja") return hours ? `${hours}時間${minutes}分` : `${minutes}分`;
  return hours ? `${hours}시간 ${minutes}분` : `${minutes}분`;
}

function formatWeight(value: number) {
  return `${Math.round(value).toLocaleString()}g`;
}

function formatDate(timestamp: number, locale: Locale, withTime = false) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  }).format(new Date(timestamp));
}

function formatClock(timestamp: number, locale: Locale) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(timestamp));
}

function weekday(day: AnalysisDay, locale: Locale) {
  if (day.isToday) return copy[locale].today;
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: "Asia/Tokyo", weekday: "short",
  }).format(new Date(day.start));
}

function percent(value: number, from: number, to: number) {
  if (to <= from) return 0;
  return Math.max(0, Math.min(100, ((value - from) / (to - from)) * 100));
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function AnalysisRangeTabs({ locale, value, onChange }: {
  locale: Locale;
  value: AnalysisRange;
  onChange: (value: AnalysisRange) => void;
}) {
  const labels: Array<[AnalysisRange, string]> = [["TODAY", copy[locale].today], ["LAST_24_HOURS", copy[locale].recent24], ["SEVEN_DAYS", copy[locale].sevenDays]];
  return <div className="analysis-range-tabs" role="group" aria-label={locale === "ko" ? "분석 기간" : "分析期間"}>
    {labels.map(([range, label]) => <button key={range} type="button" aria-pressed={range === value} onClick={() => onChange(range)}>{label}</button>)}
  </div>;
}

export function WeightEntryRow({ locale, latest, onOpen }: { locale: Locale; latest: WeightRecord | null; onOpen: () => void }) {
  const t = copy[locale];
  const supporting = latest
    ? `${t.latest} ${formatWeight(latest.valueG)} · ${formatDate(latest.timestamp, locale)} ${latest.measuredAtFacility ? t.facilityMeasure : t.homeMeasure}`
    : t.addWeight;
  return <button className="analysis-weight-entry" type="button" onClick={onOpen}>
    <span><strong>{t.weightChange}</strong><small>{supporting}</small></span><b aria-hidden="true">›</b>
  </button>;
}

export function FlowTimeline({ locale, visualization, onEditEvent }: {
  locale: Locale;
  visualization: AnalysisVisualization;
  onEditEvent: (eventId: string) => void;
}) {
  const t = copy[locale];
  const axisLabels = Array.from({ length: 5 }, (_, index) => {
    if (visualization.range === "TODAY") return index === 4 ? "24" : String(index * 6).padStart(2, "0");
    return formatClock(visualization.axisFrom + index * ((visualization.axisTo - visualization.axisFrom) / 4), locale);
  });
  const rowLabel = visualization.range === "TODAY" ? t.flow : t.rollingFlow;
  return <section className="analysis-flow" aria-labelledby="analysis-flow-title">
    <div className="analysis-section-heading"><h2 id="analysis-flow-title">{rowLabel}</h2><span>{t.tapDetail}</span></div>
    <div className="flow-axis" aria-hidden="true"><i />{axisLabels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}</div>
    <div className="flow-row">
      <strong>{t.feeding}</strong><div className="flow-track">
        {visualization.feedingMarks.map((mark) => <button
          key={mark.eventId}
          className={`flow-point feeding-point ${mark.method === "BOTTLE" ? "bottle" : "breast"}`}
          style={{ "--position": `${percent(mark.at, visualization.axisFrom, visualization.axisTo)}%` } as CSSProperties}
          aria-label={`${mark.method === "BOTTLE" ? (mark.milkType === "EXPRESSED_BREAST_MILK" ? t.expressedMilk : t.formula) : t.breast} · ${formatClock(mark.at, locale)}`}
          onClick={() => onEditEvent(mark.eventId)}
        />)}
      </div>
    </div>
    <div className="flow-row">
      <strong>{t.sleep}</strong><div className="flow-track">
        {visualization.sleepBands.map((band) => {
          const left = percent(band.start, visualization.axisFrom, visualization.axisTo);
          const right = percent(band.end, visualization.axisFrom, visualization.axisTo);
          return <button key={band.eventId} className={`flow-sleep-band${band.ongoing ? " ongoing" : ""}`} style={{ "--left": `${left}%`, "--width": `${Math.max(1, right - left)}%` } as CSSProperties} aria-label={`${t.sleep} · ${formatClock(band.start, locale)}–${formatClock(band.end, locale)}`} onClick={() => onEditEvent(band.eventId)} />;
        })}
      </div>
    </div>
    <div className="flow-row">
      <strong>{t.diaper}</strong><div className="flow-track">
        {visualization.diaperMarks.map((mark) => <button
          key={mark.eventId}
          className={`flow-point diaper-point${mark.hasStool ? " stool" : ""}`}
          style={{ "--position": `${percent(mark.at, visualization.axisFrom, visualization.axisTo)}%` } as CSSProperties}
          aria-label={`${t.diaper} · ${[mark.hasUrine ? t.urine : null, mark.hasStool ? t.stool : null].filter(Boolean).join(" + ")} · ${formatClock(mark.at, locale)}`}
          onClick={() => onEditEvent(mark.eventId)}
        />)}
      </div>
    </div>
    <div className="flow-legend" aria-hidden="true"><span><i className="legend-breast" />{t.breast}</span><span><i className="legend-bottle" />{t.bottle}</span><span><i className="legend-sleep" />{t.sleep}</span><span><i className="legend-stool" />{t.stoolIncluded}</span></div>
  </section>;
}

function dayStatus(day: AnalysisDay, locale: Locale) {
  if (day.isIncomplete) return copy[locale].incomplete;
  if (day.isToday) return copy[locale].inProgress;
  if (day.isPreApp) return copy[locale].beforeUse;
  if (day.isAppStartDay) return copy[locale].appStartDay;
  return null;
}

function dayClass(day: AnalysisDay) {
  return [day.isToday ? "today" : "", day.isIncomplete ? "incomplete" : "", day.isPreApp ? "unavailable" : "", day.isAppStartDay ? "partial" : ""].filter(Boolean).join(" ");
}

function dayBadge(day: AnalysisDay) {
  if (day.isIncomplete) return "!";
  if (day.isPreApp) return "–";
  if (day.isAppStartDay) return "◐";
  return null;
}

function formatGap(seconds: number, locale: Locale) {
  return seconds > 0 && seconds < 60 ? copy[locale].lessThanMinute : formatHoursMinutes(Math.round(seconds / 60) * 60, locale);
}

export function WeeklyCarePattern({ locale, days, averages, onEditEvent }: {
  locale: Locale;
  days: AnalysisDay[];
  averages: WeeklyAverages;
  onEditEvent: (eventId: string) => void;
}) {
  const t = copy[locale];
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const today = days.at(-1);
  const first = days[0];
  const selected = days.find((day) => day.key === selectedKey) ?? today;
  if (!first || !today || !selected) return null;

  const dateCount = locale === "ko" ? "일" : "日";
  const intervalCount = locale === "ko" ? "건" : "件";
  const selectedStatus = selected.isToday && selected.isIncomplete ? `${t.inProgress} · ${t.incomplete}` : dayStatus(selected, locale);
  const summary = [
    { label: t.recordedSleep, value: averages.sleep, sample: t.sleep, unit: dateCount, empty: t.noSleepSample },
    { label: t.awake, value: averages.awake, sample: t.awakeSamples, unit: intervalCount, empty: t.noGapSample },
    { label: t.feedingGap, value: averages.feeding, sample: t.feedingSamples, unit: intervalCount, empty: t.noGapSample },
  ];

  return <section className="weekly-pattern" aria-labelledby="weekly-pattern-title">
    <div className="analysis-section-heading"><h2 id="weekly-pattern-title">{t.weeklyPattern}</h2><span>{formatDate(first.start, locale)} – {formatDate(today.start, locale)}</span></div>
    <section className="pattern-averages" aria-labelledby="pattern-averages-title">
      <div className="trend-title"><h3 id="pattern-averages-title">{t.weeklyAverage}</h3><span>{t.average}</span></div>
      <dl>{summary.map(({ label, value, sample, unit, empty }) => <div key={label}>
        <dt>{label}</dt><dd><strong>{value ? formatGap(value.seconds, locale) : "—"}</strong><small>{value ? `${sample} ${value.count}${unit}` : empty}</small></dd>
      </div>)}</dl>
      <p>{t.awakeHelp} {t.recordsHelp}</p>
    </section>
    <label className="pattern-picker">{t.patternDate}<select aria-controls="pattern-detail" value={selected.key} onChange={(event) => setSelectedKey(event.target.value === today.key ? null : event.target.value)}>
      {days.map((day) => {
        const status = dayStatus(day, locale) ?? (!day.sleepBands.length && !day.feedings.length ? t.noRecords : null);
        return <option key={day.key} value={day.key}>{formatDate(day.start, locale)} ({weekday(day, locale)}){status && ` · ${status}`}</option>;
      })}
    </select></label>
    <div className="pattern-chart" role="img" aria-label={t.patternDescription}>
      <div className="pattern-hours" aria-hidden="true">{["00", "06", "12", "18", "24"].map((hour, index) => <span key={hour} style={{ top: `${index * 25}%` }}>{hour}</span>)}</div>
      <div className="pattern-columns" aria-hidden="true">{days.map((day) => {
        const offset = (at: number) => `${percent(at, day.start, day.start + TOKYO_DAY_MS)}%`;
        const position = (start: number, end: number) => ({ top: offset(start), height: offset(day.start + end - start) });
        const hasRecords = day.sleepBands.length || day.feedings.length;
        const status = day.isIncomplete ? t.missingDay : day.isPreApp && !hasRecords ? "—" : weekday(day, locale);
        const active = day.key === selected.key ? " selected" : "";
        return <div className={`pattern-column${active}`} key={day.key} data-date={day.key}>
          <div className={`pattern-day${day.isIncomplete ? " incomplete" : ""}`}><strong>{Number(day.key.slice(-2))}</strong><small>{status}</small></div>
          <div className="pattern-track">
            {day.sleepBands.map((band) => <i className={`pattern-sleep${band.ongoing ? " ongoing" : ""}`} key={band.eventId} style={position(band.start, band.end)} />)}
            {day.incompleteRanges.map((range, index) => <i className="pattern-incomplete" key={index} style={position(range.start, range.end)} />)}
            {day.feedings.map((feeding) => <i className="pattern-feeding" key={feeding.eventId} style={{ "--feed-top": offset(feeding.at) } as CSSProperties} />)}
            {day.isToday && <i className="pattern-future" style={{ top: offset(day.end) }} />}
          </div>
        </div>;
      })}</div>
    </div>
    <div className="pattern-legend">
      <span><i className="pattern-sleep" aria-hidden="true" />{t.recordedSleep}</span>
      <span><i className="pattern-feeding" aria-hidden="true" />{t.feedingStart}</span>
      <span><i className="pattern-incomplete" aria-hidden="true" />{t.incompleteRange}</span>
      <span><i className="pattern-future" aria-hidden="true" />{t.future}</span>
    </div>
    <section id="pattern-detail" className="pattern-detail" aria-labelledby="pattern-detail-title" aria-describedby="pattern-detail-date">
      <div className="trend-title">
        <h3 id="pattern-detail-title">{t.dailyRecords}</h3>
        <span id="pattern-detail-date">
          {formatDate(selected.start, locale)} ({weekday(selected, locale)})
          {selectedStatus && ` · ${selectedStatus}`}
        </span>
      </div>
      <div className="pattern-sleep-heading">
        <h4>{t.sleepRecords}</h4>
        {selected.sleepBands.length > 0 && <strong>{t.sleepTotal} {formatHoursMinutes(selected.metrics.sleepSeconds, locale)}</strong>}
      </div>
      {selected.sleepBands.length ? <ul aria-label={t.sleepRecords}>{selected.sleepBands.map((band) => <li key={band.eventId}>
        <button className="pattern-record" type="button" onClick={() => onEditEvent(band.eventId)}>
          <span>
            <span className="pattern-sleep-period">{formatClock(band.start, locale)}–{band.end === selected.start + TOKYO_DAY_MS ? "24:00" : formatClock(band.end, locale)}</span>
            {band.ongoing && <small>{t.duringSleep}</small>}
          </span>
          <b aria-hidden="true">›</b>
        </button>
      </li>)}</ul> : <p>{t.noSleep}</p>}
      <h4>{t.feedingRecords}</h4>
      {selected.feedings.length ? <>
        <p id="pattern-feeding-help">{t.feedingGapHelp}</p>
        <div className="pattern-feeding-columns" aria-hidden="true"><span>{t.feedingStartTime}</span><span>{t.previousFeedingGap}</span></div>
        <ul aria-describedby="pattern-feeding-help">{selected.feedings.map(({ eventId, at, detail, ongoing, gap }) => {
          const previous = gap && (gap.from >= selected.start ? formatClock(gap.from, locale)
            : gap.from >= selected.start - TOKYO_DAY_MS ? `${t.previousDay} ${formatClock(gap.from, locale)}` : formatDate(gap.from, locale, true));
          const type = detail?.method === "BREAST" ? t.breast : detail?.milkType === "EXPRESSED_BREAST_MILK" ? t.expressedMilk
            : detail?.milkType === "FORMULA" ? t.formula : detail ? t.bottle : t.feeding;
          const status = gap?.issue === "incomplete" ? t.gapIncomplete : gap?.issue === "empty-day" ? t.gapEmptyDay
            : gap?.seconds === 0 ? t.sameStart : !gap ? t.noPrevious : null;
          const editable = detail && !ongoing;
          const content = <>
            <span>
              <span className="sr-only">{t.feedingStartTime} </span><strong>{formatClock(at, locale)}</strong>
              <small>{type}{ongoing && ` · ${t.duringFeeding}`}</small>
            </span>
            <span>
              <span className="sr-only">{t.previousFeedingGap} </span>
              <strong>{gap ? formatGap(gap.seconds, locale) : "—"}</strong>{editable && <b aria-hidden="true">›</b>}
              {previous && <small>{t.previousFeedingStart} {previous}</small>}
              {status && <small>{status}</small>}
            </span>
          </>;
          return <li key={eventId}>{editable ? <button className="pattern-record pattern-feeding-record" type="button" onClick={() => onEditEvent(eventId)}>{content}</button> : <div className="pattern-record pattern-feeding-record">{content}</div>}</li>;
        })}</ul>
      </> : <p>{t.noFeeding}</p>}
    </section>
  </section>;
}

export function SevenDayCharts({ locale, days }: { locale: Locale; days: AnalysisDay[] }) {
  const t = copy[locale];
  const [selectedKey, setSelectedKey] = useState(days.at(-1)?.key ?? "");
  const selected = days.find((day) => day.key === selectedKey) ?? days.at(-1) ?? null;
  const usable = days.filter((day) => day.usableForComparison);
  const feedingAverage = average(usable.map((day) => day.metrics.feedingCount));
  const maxFeeding = Math.max(1, ...days.map((day) => day.metrics.feedingCount), feedingAverage ?? 0);
  const maxDiaper = Math.max(1, ...days.map((day) => Math.max(day.metrics.urineCount, day.metrics.stoolCount)));
  const maxSleep = Math.max(3600, ...days.map((day) => day.metrics.sleepSeconds));
  const sleepPoints = days.map((day, index) => ({ x: days.length === 1 ? 50 : (index / (days.length - 1)) * 100, y: 92 - (day.metrics.sleepSeconds / maxSleep) * 80, day }));
  const sleepLabel = (day: AnalysisDay) => day.sleepBands.length ? formatHoursMinutes(day.metrics.sleepSeconds, locale) : t.noSleep;
  return <section className="analysis-week" aria-labelledby="analysis-week-title">
    <div className="analysis-section-heading week-heading"><h2 id="analysis-week-title">{t.sevenTitle}</h2><span>{t.sevenHelp}</span></div>

    <section className="trend-section" aria-labelledby="feeding-trend-title">
      <div className="trend-title"><h3 id="feeding-trend-title">{t.feedingCount}</h3><span>{feedingAverage === null ? "—" : `${t.average} ${feedingAverage.toFixed(1)}${locale === "ko" ? "회" : "回"}`}</span></div>
      <div className="week-bars" style={{ "--average-bottom": `${feedingAverage === null ? 0 : 18 + (feedingAverage / maxFeeding) * 72}%` } as CSSProperties}>
        {days.map((day) => <button key={day.key} className={dayClass(day)} aria-pressed={selected?.key === day.key} aria-label={`${formatDate(day.start, locale)} · ${t.feedingCount} ${day.metrics.feedingCount}`} onClick={() => setSelectedKey(day.key)}>
          <i className="single-bar" style={{ "--height": `${(day.metrics.feedingCount / maxFeeding) * 100}%` } as CSSProperties} /><small>{weekday(day, locale)}</small>{dayBadge(day) && <b>{dayBadge(day)}</b>}
        </button>)}
      </div>
    </section>

    <section className="trend-section" aria-labelledby="diaper-trend-title">
      <div className="trend-title"><h3 id="diaper-trend-title">{t.diaperCount}</h3><span>{t.urine} / {t.stool}</span></div>
      <div className="week-bars paired">
        {days.map((day) => <button key={day.key} className={dayClass(day)} aria-pressed={selected?.key === day.key} aria-label={`${formatDate(day.start, locale)} · ${t.urine} ${day.metrics.urineCount} · ${t.stool} ${day.metrics.stoolCount}`} onClick={() => setSelectedKey(day.key)}>
          <span><i className="urine-bar" style={{ "--height": `${(day.metrics.urineCount / maxDiaper) * 100}%` } as CSSProperties} /><i className="stool-bar" style={{ "--height": `${(day.metrics.stoolCount / maxDiaper) * 100}%` } as CSSProperties} /></span><small>{weekday(day, locale)}</small>{dayBadge(day) && <b>{dayBadge(day)}</b>}
        </button>)}
      </div>
      <div className="trend-legend" aria-hidden="true"><span><i className="urine-key" />{t.urine}</span><span><i className="stool-key" />{t.stool}</span></div>
    </section>

    <section className="trend-section" aria-labelledby="sleep-trend-title">
      <div className="trend-title"><h3 id="sleep-trend-title">{t.recordedSleep}</h3></div>
      <div className="week-line-chart">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {sleepPoints.map((point, index) => {
            const next = sleepPoints[index + 1];
            return point.day.sleepBands.length > 0 && next && next.day.sleepBands.length > 0
              ? <polyline key={point.day.key} points={`${point.x},${point.y} ${next.x},${next.y}`} /> : null;
          })}
          {sleepPoints.filter((point) => point.day.sleepBands.length).map((point) => <circle key={point.day.key} className={[point.day.isIncomplete ? "incomplete" : "", point.day.isAppStartDay ? "partial" : ""].filter(Boolean).join(" ")} cx={point.x} cy={point.y} r="2.2" />)}
        </svg>
        <div className="week-line-targets">{sleepPoints.map((point) => <button key={point.day.key} className={dayClass(point.day)} aria-pressed={selected?.key === point.day.key} aria-label={`${formatDate(point.day.start, locale)} · ${t.recordedSleep} · ${sleepLabel(point.day)}`} onClick={() => setSelectedKey(point.day.key)}><small>{weekday(point.day, locale)}</small>{dayBadge(point.day) && <b>{dayBadge(point.day)}</b>}</button>)}</div>
      </div>
    </section>

    {selected && <p className="trend-selection" role="status"><strong>{formatDate(selected.start, locale)}</strong><span>{t.feeding} {selected.metrics.feedingCount}{locale === "ko" ? "회" : "回"} · {t.diaper} {selected.metrics.urineCount}/{selected.metrics.stoolCount} · {sleepLabel(selected)}</span>{dayStatus(selected, locale) && <small>{dayStatus(selected, locale)}</small>}</p>}
  </section>;
}

export function buildVisualization(snapshot: CareSnapshot, baby: Baby, range: AnalysisRange, now: number) {
  return createAnalysisVisualization(snapshot, baby, range, now);
}

export function WeightChangeView({ locale, baby, snapshot, now, onBack, onRecord, onEditEvent }: {
  locale: Locale;
  baby: Baby;
  snapshot: CareSnapshot;
  now: number;
  onBack: () => void;
  onRecord: () => void;
  onEditEvent: (eventId: string) => void;
}) {
  const t = copy[locale];
  const [range, setRange] = useState<"30" | "ALL">("30");
  const allRecords = useMemo(() => getWeightRecords(snapshot, baby.id, now), [baby.id, now, snapshot]);
  const invalidRecords = useMemo(() => getInvalidWeightRecords(snapshot, baby.id, now), [baby.id, now, snapshot]);
  const records = useMemo(() => range === "ALL" ? allRecords : allRecords.filter((record) => record.timestamp >= now - 30 * 86_400_000), [allRecords, now, range]);
  const scale = useMemo(() => createWeightScale(records), [records]);
  const latest = allRecords.at(-1) ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = records.find((record) => record.eventId === selectedId) ?? latest;
  const firstTimestamp = records[0]?.timestamp ?? now;
  const lastTimestamp = records.at(-1)?.timestamp ?? now;
  const xPosition = (record: WeightRecord) => records.length <= 1 ? 50 : 4 + percent(record.timestamp, firstTimestamp, lastTimestamp) * 0.92;
  const yPosition = (record: WeightRecord) => !scale ? 50 : 8 + (1 - (record.valueG - scale.min) / (scale.max - scale.min)) * 72;
  const points = records.map((record) => `${xPosition(record)},${yPosition(record)}`).join(" ");
  const xLabels = records.length <= 4 ? records : [records[0], records[Math.round((records.length - 1) / 3)], records[Math.round(((records.length - 1) * 2) / 3)], records.at(-1)!];
  const labelsShareDay = records.length > 1 && formatDate(firstTimestamp, locale) === formatDate(lastTimestamp, locale);

  return <div className="screen weight-change-screen">
    <header className="weight-change-header"><button className="icon-button" type="button" aria-label={t.back} onClick={onBack}><ArrowLeftIcon /></button><div><p>{baby.displayName}</p><h1>{t.weightChange}</h1></div></header>
    <div className="weight-range-tabs" role="group" aria-label={locale === "ko" ? "체중 기간" : "体重の期間"}><button aria-pressed={range === "30"} onClick={() => setRange("30")}>{t.recent30}</button><button aria-pressed={range === "ALL"} onClick={() => setRange("ALL")}>{t.all}</button></div>
    {invalidRecords.length > 0 && <button className="weight-invalid-alert" type="button" onClick={() => onEditEvent(invalidRecords[0].eventId)}><span><strong>{t.invalidWeight}</strong><small>{locale === "ko" ? `${invalidRecords.length}건 · 수정하거나 삭제해주세요.` : `${invalidRecords.length}件・修正または削除してください。`}</small></span><b>{t.invalidWeightAction} ›</b></button>}
    {!latest ? <section className="weight-empty"><strong>{t.noWeight}</strong><span>{t.noWeightHelp}</span><button type="button" onClick={onRecord}>{t.recordWeight}</button></section> : <>
      <section className="weight-latest"><div><span>{t.latestWeight}</span><strong>{formatWeight(latest.valueG)}</strong><small>{formatDate(latest.timestamp, locale, true)} · {latest.measuredAtFacility ? t.facilityMeasure : t.homeMeasure}</small></div><button type="button" onClick={onRecord}>＋ {t.recordWeight}</button></section>
      {records.length === 0 ? <p className="weight-one-record">{t.noRangeWeight}</p> : records.length < 2 ? <p className="weight-one-record">{t.oneWeight}</p> : scale && <section className="weight-chart-section" aria-labelledby="weight-chart-title">
        <div className="analysis-section-heading"><h2 id="weight-chart-title">{t.measuredRecords}</h2><span>{t.tapPoint}</span></div>
        <div className="weight-chart">
          <div className="weight-y-axis" aria-hidden="true">{scale.ticks.map((tick) => <span key={tick}>{(tick / 1000).toFixed(1)}kg</span>)}</div>
          <div className="weight-plot">
            <div className="weight-grid" aria-hidden="true">{scale.ticks.map((tick) => <i key={tick} />)}</div>
            <svg viewBox="0 0 100 88" preserveAspectRatio="none" role="img" aria-label={locale === "ko" ? `${records.length}개의 체중 측정 변화` : `${records.length}件の体重測定の変化`}><polyline points={points} />{records.map((record) => record.measuredAtFacility ? <rect key={record.eventId} x={xPosition(record) - 1.8} y={yPosition(record) - 1.8} width="3.6" height="3.6" transform={`rotate(45 ${xPosition(record)} ${yPosition(record)})`} /> : <circle key={record.eventId} cx={xPosition(record)} cy={yPosition(record)} r="2" />)}</svg>
            <div className="weight-point-targets">{records.map((record) => <button key={record.eventId} className={record.measuredAtFacility ? "facility" : "home"} aria-pressed={selected?.eventId === record.eventId} style={{ "--x": `${xPosition(record)}%`, "--y": `${yPosition(record)}%` } as CSSProperties} aria-label={`${formatDate(record.timestamp, locale, true)} · ${formatWeight(record.valueG)} · ${record.measuredAtFacility ? t.facilityMeasure : t.homeMeasure}`} onClick={() => setSelectedId(record.eventId)} />)}</div>
            <div className="weight-x-axis" aria-hidden="true">{xLabels.map((record) => <span key={record.eventId}>{labelsShareDay ? formatClock(record.timestamp, locale) : formatDate(record.timestamp, locale)}</span>)}</div>
          </div>
        </div>
        <div className="weight-chart-legend" aria-hidden="true"><span><i />{t.homeMeasure}</span><span><i className="facility" />{t.facilityMeasure}</span></div>
        {selected && <button className="weight-selection" type="button" onClick={() => onEditEvent(selected.eventId)}><span><strong>{formatDate(selected.timestamp, locale, true)} · {selected.measuredAtFacility ? t.facilityMeasure : t.homeMeasure}</strong><small>{selected.note || (locale === "ko" ? "메모 없음" : "メモなし")}</small></span><b>{formatWeight(selected.valueG)} ›</b></button>}
      </section>}
      <section className="weight-record-list" aria-label={t.measuredRecords}>{[...records].reverse().map((record) => <button key={record.eventId} type="button" onClick={() => onEditEvent(record.eventId)}><span><strong>{formatDate(record.timestamp, locale, true)} · {record.measuredAtFacility ? t.facilityMeasure : t.homeMeasure}</strong><small>{record.note || (locale === "ko" ? "메모 없음" : "メモなし")}</small></span><b>{formatWeight(record.valueG)} ›</b></button>)}</section>
    </>}
    <p className="weight-disclaimer">{t.disclaimer}</p>
  </div>;
}
