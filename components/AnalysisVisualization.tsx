"use client";

import { useState, type CSSProperties } from "react";
import type { Baby, CareSnapshot, Locale } from "@/lib/domain";
import {
  createAnalysisVisualization,
  type AnalysisDay,
  type AnalysisRange,
  type AnalysisVisualization,
  type WeeklyAverages,
} from "@/lib/analysis-visualization";
import { TOKYO_DAY_MS, tokyoDayStart } from "@/lib/time";
import { sleepKindLabel } from "@/lib/sleep-kind";
import { ChevronIcon } from "./Icons";

const copy = {
  ko: {
    today: "오늘", recent24: "최근 24시간", sevenDays: "7일",
    flow: "오늘의 흐름", rollingFlow: "최근 24시간의 흐름", tapDetail: "기록을 누르면 상세보기",
    feeding: "수유", sleep: "수면", diaper: "기저귀", breast: "모유", bottle: "젖병", formula: "분유", expressedMilk: "유축 모유", stoolIncluded: "대변 포함",
    recordedSleep: "기록된 수면", urine: "소변", stool: "대변", average: "완료일 평균",
    inProgress: "진행 중", incomplete: "기록 누락 표시", beforeUse: "앱 사용 전", appStartDay: "앱 사용 시작일",
    weeklyPattern: "주간 생활 패턴", weeklyAverage: "7일 평균", awake: "깨어 있는 시간", feedingGap: "수유 기록 간격",
    awakeHelp: "한 번 깬 뒤 다시 잠들기까지의 평균이에요.", recordsHelp: "기록을 빠뜨리면 간격이 길게 계산될 수 있어요.",
    patternDate: "상세 날짜", feedingStart: "수유 시작", future: "현재 이후", incompleteRange: "누락 구간", missingDay: "누락",
    noRecords: "기록 없음", noSleep: "수면 기록 없음", noFeeding: "수유 기록 없음", noPrevious: "앞선 수유 기록 없음",
    duringSleep: "수면 진행 중", duringFeeding: "수유 진행 중", previousDay: "전날", lessThanMinute: "1분 미만",
    gapIncomplete: "사이에 기록 누락 표시가 있어요.", gapEmptyDay: "사이에 수유 기록이 없는 날이 있어요.", sameStart: "시작 시각이 같아요.",
    noSleepSample: "집계할 수면 기록이 없어요.", noGapSample: "집계할 간격이 없어요.", awakeSamples: "깨어 있던 구간", feedingSamples: "수유 간격",
    sleepByKind: "낮잠·밤잠", sleepByKindHelp: "낮잠과 밤잠은 잠든 날짜에 모아요.", noSleepKinds: "분류된 완료 기록 없음", sleepKindConflict: "분류가 다르게 겹친 기록은 낮잠·밤잠 집계에서 제외했어요.", nextDay: "다음 날", startedEarlier: "이전 날짜에 시작", calendarSleepTotal: "날짜 내 합계",
    dailyRecords: "날짜별 기록", sleepRecords: "수면 기록", sleepTotal: "합계", feedingRecords: "수유 기록", feedingStartTime: "수유 시작 시각",
    previousFeedingStart: "이전 수유 시작", previousFeedingGap: "이전 수유와의 간격", feedingGapHelp: "이전 수유 시작부터 이번 수유 시작까지의 시간이에요.",
    patternDescription: "도쿄 시각 기준 7일 기록. 세로 막대는 수면, 가로선은 수유 시작입니다. 날짜 선택에서 각 기록을 확인할 수 있어요.",
  },
  ja: {
    today: "今日", recent24: "直近24時間", sevenDays: "7日",
    flow: "今日の流れ", rollingFlow: "直近24時間の流れ", tapDetail: "記録を押すと詳細を表示",
    feeding: "授乳", sleep: "睡眠", diaper: "おむつ", breast: "母乳", bottle: "哺乳びん", formula: "ミルク", expressedMilk: "搾母乳", stoolIncluded: "うんちを含む",
    recordedSleep: "記録された睡眠", urine: "おしっこ", stool: "うんち", average: "完了日の平均",
    inProgress: "進行中", incomplete: "記録漏れの印", beforeUse: "利用開始前", appStartDay: "利用開始日",
    weeklyPattern: "週間生活パターン", weeklyAverage: "7日間の平均", awake: "起きている時間", feedingGap: "授乳記録の間隔",
    awakeHelp: "起きてから次に眠るまでの平均です。", recordsHelp: "記録漏れがあると、間隔が長く計算されることがあります。",
    patternDate: "詳細の日付", feedingStart: "授乳開始", future: "現在より後", incompleteRange: "記録漏れの範囲", missingDay: "漏れ",
    noRecords: "記録なし", noSleep: "睡眠記録なし", noFeeding: "授乳記録なし", noPrevious: "前の授乳記録なし",
    duringSleep: "睡眠中", duringFeeding: "授乳中", previousDay: "前日", lessThanMinute: "1分未満",
    gapIncomplete: "この間に記録漏れの印があります。", gapEmptyDay: "この間に授乳記録のない日があります。", sameStart: "開始時刻が同じです。",
    noSleepSample: "集計できる睡眠記録がありません。", noGapSample: "集計できる間隔がありません。", awakeSamples: "起きていた区間", feedingSamples: "授乳間隔",
    sleepByKind: "昼寝・夜の睡眠", sleepByKindHelp: "昼寝と夜の睡眠は、寝始めた日に集計します。", noSleepKinds: "分類済みの完了記録なし", sleepKindConflict: "異なる分類で重なった記録は分類別の集計から除きました。", nextDay: "翌日", startedEarlier: "前日以前に開始", calendarSleepTotal: "当日内の合計",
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
  const classified = selected.classifiedSleep;
  const hasClassifiedSleep = classified && classified.napSeconds + classified.nightSeconds > 0;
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
      <div className="pattern-classified-sleep">
        <strong>{t.sleepByKind}</strong>
        {averages.classifiedSleep ? <span>{sleepKindLabel("NAP", locale)} {formatGap(averages.classifiedSleep.napSeconds, locale)} · {sleepKindLabel("NIGHT", locale)} {formatGap(averages.classifiedSleep.nightSeconds, locale)} <small>({averages.classifiedSleep.count}{dateCount})</small></span> : <small>{t.noSleepKinds}</small>}
      </div>
      <p>{t.sleepByKindHelp}</p>
      <p>{t.awakeHelp} {t.recordsHelp}</p>
    </section>
    <label className="pattern-picker">{t.patternDate}<span className="inset-select"><select aria-controls="pattern-detail" value={selected.key} onChange={(event) => setSelectedKey(event.target.value === today.key ? null : event.target.value)}>
      {days.map((day) => {
        const status = dayStatus(day, locale) ?? (!day.sleepBands.length && !day.feedings.length ? t.noRecords : null);
        return <option key={day.key} value={day.key}>{formatDate(day.start, locale)} ({weekday(day, locale)}){status && ` · ${status}`}</option>;
      })}
    </select><ChevronIcon /></span></label>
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
        {selected.sleepBands.length > 0 && <strong>{selected.sleepBands.some((band) => band.classification) ? t.calendarSleepTotal : t.sleepTotal} {formatHoursMinutes(selected.metrics.sleepSeconds, locale)}</strong>}
      </div>
      {hasClassifiedSleep && <p className="pattern-classified-sleep"><strong>{t.sleepByKind}</strong> <span>{sleepKindLabel("NAP", locale)} {formatGap(classified.napSeconds, locale)} · {sleepKindLabel("NIGHT", locale)} {formatGap(classified.nightSeconds, locale)}</span></p>}
      {classified?.hasConflict && <p>{t.sleepKindConflict}</p>}
      {selected.sleepBands.length ? <ul aria-label={t.sleepRecords}>{selected.sleepBands.map((band) => {
        const classification = band.classification;
        const earlierStart = classification && classification.start < selected.start;
        const fullEnd = !earlierStart && classification ? classification.completedEnd : null;
        const endDay = fullEnd === null ? null : tokyoDayStart(fullEnd);
        const endDate = endDay === selected.start + TOKYO_DAY_MS ? `${t.nextDay} `
          : endDay !== null && endDay > selected.start ? `${formatDate(endDay, locale)} ` : "";
        const end = fullEnd === null && band.end === selected.start + TOKYO_DAY_MS ? "24:00" : `${endDate}${formatClock(fullEnd ?? band.end, locale)}`;
        return <li key={band.eventId}>
          <button className="pattern-record" type="button" onClick={() => onEditEvent(band.eventId)}>
            <span>
              <span className="pattern-sleep-period">{formatClock(band.start, locale)}–{end}</span>
              <small>{sleepKindLabel(classification?.kind, locale)}{earlierStart && ` · ${t.startedEarlier}`}{band.ongoing && ` · ${t.duringSleep}`}</small>
            </span>
            <b aria-hidden="true">›</b>
          </button>
        </li>;
      })}</ul> : <p>{t.noSleep}</p>}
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

export function buildVisualization(snapshot: CareSnapshot, baby: Baby, range: AnalysisRange, now: number) {
  return createAnalysisVisualization(snapshot, baby, range, now);
}
