"use client";

import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from "react";
import type { Baby, CareSnapshot, Locale } from "@/lib/domain";
import {
  createAnalysisVisualization,
  weeklyPointLayout,
  type AnalysisDay,
  type AnalysisRange,
  type AnalysisVisualization,
  type WeeklyAverages,
} from "@/lib/analysis-visualization";
import { formatHoursMinutes, formatSleepDuration, TOKYO_DAY_MS, tokyoDayStart } from "@/lib/time";
import { sleepKindLabel } from "@/lib/sleep-kind";
import { ChevronIcon, DropIcon, SpoonIcon } from "./Icons";

const patternHours = Array.from({ length: 9 }, (_, index) => index * 3);

const copy = {
  ko: {
    today: "오늘", recent24: "최근 24시간", sevenDays: "7일",
    flow: "오늘의 흐름", rollingFlow: "최근 24시간의 흐름", tapDetail: "기록을 누르면 상세보기",
    shortSleepHelp: "짧은 수면은 아래 목록에서 확인", overlappingSleep: "겹치는 수면 기록",
    feeding: "수유", sleep: "수면", diaper: "기저귀", breast: "모유", bottle: "젖병", formula: "분유", expressedMilk: "유축 모유", stoolIncluded: "대변 포함",
    recordedSleep: "기록된 수면", urine: "소변", stool: "대변",
    inProgress: "진행 중", incomplete: "기록 누락 표시", beforeUse: "앱 사용 전", appStartDay: "앱 사용 시작일",
    weekNavigation: "7일 단위로 이동", previousWeek: "이전 7일", nextWeek: "다음 7일", latestWeek: "최근 7일로",
    firstWeek: "첫 기록이 있는 주예요.", emptyWeek: "이 기간에 남긴 기록이 없어요.", weekError: "지난 기록을 불러오지 못했어요.",
    pastAverageScope: "선택한 7일 중 집계 가능한 날의 평균이에요.",
    weeklyPattern: "주간 생활 패턴", weeklyAverage: "7일 평균", openAverage: "7일 평균 상세보기", awake: "깨어 있는 시간", feedingGap: "수유 간격",
    close: "닫기", tokyoTime: "도쿄 시각", sleepAverage: "기록된 수면의 하루 평균", dailyTotal: "하루 합계", dailyCount: "하루 횟수", perNap: "한 번당 시간", times: "회", entries: "건",
    awakeHelp: "깬 뒤 다시 잠들기까지", recordsHelp: "기록을 빠뜨리면 간격이 길게 계산될 수 있어요.",
    averageScope: "오늘은 평균에서 제외해요.", averageMethod: "집계 기준 보기", averageDays: "앱 사용 전, 앱을 시작한 날의 부분 기록, 누락 표시가 있는 날은 평균에서 제외해요. 분류가 다르게 겹친 수면이 있는 날은 낮잠·밤잠 평균에서 제외해요.", napMethod: "겹치는 낮잠은 한 번으로 세어요.",
    patternDate: "날짜 변경", feedingStart: "수유", future: "현재 이후", incompleteRange: "누락 구간", missingDay: "누락",
    noRecords: "기록 없음", noSleep: "수면 기록 없음", noFeeding: "수유 기록 없음", noPrevious: "앞선 수유 기록 없음",
    duringSleep: "수면 진행 중", duringFeeding: "수유 진행 중", previousDay: "전날", lessThanMinute: "1분 미만",
    gapIncomplete: "사이에 기록 누락 표시가 있어요.", gapEmptyDay: "사이에 수유 기록이 없는 날이 있어요.", sameStart: "시작 시각이 같아요.",
    noSleepSample: "집계할 수면 기록이 없어요.", noGapSample: "집계할 간격이 없어요.",
    sleepByKindHelp: "밤잠은 깬 날짜에, 낮잠은 잠든 날짜에 합산해요.", noSleepKinds: "집계할 수면 없음", sleepKindConflict: "분류가 다르게 겹친 기록은 낮잠·밤잠 집계에서 제외했어요.", sleepOverlap: "날짜가 다른 수면 기록이 겹치면 합계에 한 번만 넣어요.", sleepChartOnly: "차트에만 표시", sleepOnAnotherDay: "차트에는 수면 막대가 있지만, 이 날짜에 합산되는 수면은 없어요.", now: "현재",
    sleepChartSpans: "이 날짜의 차트에만 표시된 수면 구간",
    solidFood: "이유식・간식", solidFoodRecords: "이유식・간식 기록", supplement: "영양제", supplementRecords: "영양제 기록",
    dailyRecords: "날짜별 기록", sleepRecords: "수면 기록", sleepTotal: "수면 합계", feedingRecords: "수유 기록", feedingStartTime: "수유 시작 시각", urineRecords: "소변 기록", stoolRecords: "대변 기록",
    previousFeedingGap: "이전 수유와의 간격",
    patternDescription: "도쿄 시각 기준 7일 기록. 눈금은 3시간 간격이에요. 세로 막대는 수면, 파란 선은 수유, 숟가락은 이유식・간식, 노란 물방울은 소변, 스티커는 대변, 알약은 영양제 기록이에요. 날짜를 고르면 각 기록을 확인할 수 있어요.",
  },
  ja: {
    today: "今日", recent24: "直近24時間", sevenDays: "7日",
    flow: "今日の流れ", rollingFlow: "直近24時間の流れ", tapDetail: "記録を押すと詳細を表示",
    shortSleepHelp: "短い睡眠は下の一覧で確認", overlappingSleep: "重なっている睡眠記録",
    feeding: "授乳", sleep: "睡眠", diaper: "おむつ", breast: "母乳", bottle: "哺乳びん", formula: "ミルク", expressedMilk: "搾母乳", stoolIncluded: "うんちを含む",
    recordedSleep: "記録された睡眠", urine: "おしっこ", stool: "うんち",
    inProgress: "進行中", incomplete: "記録漏れの印", beforeUse: "利用開始前", appStartDay: "利用開始日",
    weekNavigation: "7日ずつ移動", previousWeek: "前の7日間", nextWeek: "次の7日間", latestWeek: "直近7日間へ",
    firstWeek: "最初の記録がある週です。", emptyWeek: "この期間に記録はありません。", weekError: "過去の記録を読み込めませんでした。",
    pastAverageScope: "選択した7日間のうち、集計対象日の平均です。",
    weeklyPattern: "週間生活パターン", weeklyAverage: "7日間の平均", openAverage: "7日間の平均を見る", awake: "起きている時間", feedingGap: "授乳間隔",
    close: "閉じる", tokyoTime: "東京時間", sleepAverage: "記録された睡眠の1日平均", dailyTotal: "1日の合計", dailyCount: "1日の回数", perNap: "1回あたりの時間", times: "回", entries: "件",
    awakeHelp: "起きてから次に眠るまで", recordsHelp: "記録漏れがあると、間隔が長く計算されることがあります。",
    averageScope: "今日は平均から除きます。", averageMethod: "集計方法を見る", averageDays: "利用開始前、利用を開始した日の一部の記録、記録漏れの印がある日は平均から除きます。異なる分類の睡眠が重なった日は、昼寝・夜の睡眠の平均から除きます。", napMethod: "重なった昼寝は1回として数えます。",
    patternDate: "日付を変更", feedingStart: "授乳開始", future: "現在より後", incompleteRange: "記録漏れの範囲", missingDay: "漏れ",
    noRecords: "記録なし", noSleep: "睡眠記録なし", noFeeding: "授乳記録なし", noPrevious: "前の授乳記録なし",
    duringSleep: "睡眠中", duringFeeding: "授乳中", previousDay: "前日", lessThanMinute: "1分未満",
    gapIncomplete: "この間に記録漏れの印があります。", gapEmptyDay: "この間に授乳記録のない日があります。", sameStart: "開始時刻が同じです。",
    noSleepSample: "集計できる睡眠記録がありません。", noGapSample: "集計できる間隔がありません。",
    sleepByKindHelp: "夜の睡眠は起きた日、昼寝は寝始めた日に集計します。", noSleepKinds: "集計できる睡眠なし", sleepKindConflict: "異なる分類で重なった記録は分類別の集計から除きました。", sleepOverlap: "集計日が異なる睡眠記録が重なるときは、合計に一度だけ含めます。", sleepChartOnly: "グラフのみに表示", sleepOnAnotherDay: "グラフに睡眠の帯がありますが、この日の合計に入る睡眠はありません。", now: "現在",
    sleepChartSpans: "この日のグラフのみに表示される睡眠時間帯",
    solidFood: "離乳食・おやつ", solidFoodRecords: "離乳食・おやつの記録", supplement: "サプリメント", supplementRecords: "サプリメントの記録",
    dailyRecords: "日付ごとの記録", sleepRecords: "睡眠記録", sleepTotal: "睡眠の合計", feedingRecords: "授乳記録", feedingStartTime: "授乳の開始時刻", urineRecords: "おしっこの記録", stoolRecords: "うんちの記録",
    previousFeedingGap: "前回からの間隔",
    patternDescription: "東京時間での7日間の記録。目盛りは3時間間隔です。縦棒は睡眠、青い線は授乳、スプーンは離乳食・おやつ、黄色いしずくはおしっこ、ステッカーはうんち、カプセルはサプリメントの記録です。日付を選ぶと詳細を確認できます。",
  },
} as const;

function formatDate(timestamp: number, locale: Locale, withTime = false) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}),
  }).format(new Date(timestamp));
}

function formatClock(timestamp: number, locale: Locale, withSeconds = false) {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    second: withSeconds ? "2-digit" : undefined,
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

type ChartPoint = { eventId: string; at: number; label: string; appearance: string; spoon?: boolean };

function FlowPoints({ locale, row, title, marks, onEditEvent, axisFrom, axisTo }: {
  locale: Locale; row: string; title: string; marks: ChartPoint[]; onEditEvent: (id: string) => void; axisFrom: number; axisTo: number;
}) {
  const t = copy[locale];
  const [selection, setSelection] = useState<{ ids: string[]; trigger: HTMLButtonElement } | null>(null);
  const firstOption = useRef<HTMLButtonElement>(null);
  const pickerLabel = locale === "ko" ? title + " 기록을 선택하세요" : title + "の記録を選んでください";
  const daysByMinute = new Map<string, number | null>();
  const byMinute = new Map<string, number>();
  const bySecond = new Map<string, number>();
  const identity = (point: ChartPoint, unit: "minute" | "second") =>
    point.label + "|" + Math.floor(point.at / (unit === "minute" ? 60_000 : 1000));
  const displayMinute = (point: ChartPoint) =>
    point.label + "|" + Math.floor((point.at - tokyoDayStart(point.at)) / 60_000);
  for (const point of marks) {
    const minute = identity(point, "minute");
    const second = identity(point, "second");
    const key = displayMinute(point);
    const day = tokyoDayStart(point.at);
    const seenDay = daysByMinute.get(key);
    daysByMinute.set(key, seenDay === undefined || seenDay === day ? day : null);
    byMinute.set(minute, (byMinute.get(minute) ?? 0) + 1);
    bySecond.set(second, (bySecond.get(second) ?? 0) + 1);
  }
  const ordinals = new Map<string, number>();
  const entries = new Map(marks.map((point) => {
    const second = identity(point, "second");
    const ordinal = (ordinals.get(second) ?? 0) + 1;
    ordinals.set(second, ordinal);
    const clock = formatClock(point.at, locale, (byMinute.get(identity(point, "minute")) ?? 0) > 1);
    const onMultipleDays = daysByMinute.get(displayMinute(point)) === null;
    const time = (onMultipleDays ? shortTokyoDate.format(point.at) + " " : "") + clock;
    const label = point.label + ((bySecond.get(second) ?? 0) > 1 ? " (" + ordinal + ")" : "");
    return [point.eventId, { time, label }];
  }));
  const candidates = selection?.ids.filter((id) => entries.has(id)) ?? [];

  useEffect(() => { if (selection) firstOption.current?.focus(); }, [selection]);

  function closePicker() {
    if (selection?.trigger.isConnected) selection.trigger.focus();
    setSelection(null);
  }

  return <>
    <div className="flow-row">
      <strong className={row === "food" ? "flow-food-label" : undefined}>{row === "food" && locale === "ko" ? <>이유식・<wbr />간식</> : title}</strong>
      <div className="flow-track">
        {marks.map((point) => {
          const { time, label } = entries.get(point.eventId)!;
          return <button key={point.eventId} type="button" className={"flow-point " + point.appearance}
            style={{ "--position": percent(point.at, axisFrom, axisTo) + "%" } as CSSProperties}
            data-flow-id={point.eventId} aria-label={label + " · " + time}
            onClick={(event) => {
              // Keyboard and assistive activation have no hit coordinates.
              if (event.detail !== 0) {
                const { clientX, clientY, currentTarget } = event;
                const ids = Array.from(currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>("button[data-flow-id]")).flatMap((button) => {
                  const rect = button.getBoundingClientRect();
                  const id = button.dataset.flowId;
                  return id && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom ? [id] : [];
                });
                if (ids.length > 1) { setSelection({ ids, trigger: currentTarget }); return; }
              }
              onEditEvent(point.eventId);
            }}>{point.spoon && <SpoonIcon />}</button>;
        })}
      </div>
    </div>
    {candidates.length > 0 && <section className="flow-record-picker" aria-label={pickerLabel} onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); closePicker(); }
    }}>
      <div><strong>{pickerLabel}</strong><button type="button" onClick={closePicker}>{t.close}</button></div>
      <ul>{candidates.map((id, index) => {
        const { time, label } = entries.get(id)!;
        return <li key={id}><button type="button" ref={index === 0 ? firstOption : undefined} onClick={() => onEditEvent(id)}><b>{time}</b><span>{label}</span><ChevronIcon /></button></li>;
      })}</ul>
    </section>}
  </>;
}


export function FlowTimeline({ locale, visualization, onEditEvent }: {
  locale: Locale;
  visualization: AnalysisVisualization;
  onEditEvent: (eventId: string) => void;
}) {
  const t = copy[locale];
  const sleepListRef = useRef<HTMLDetailsElement>(null);
  const sleepEntries = visualization.sleepBands.map((band) => {
    const end = band.originalEnd;
    const withSeconds = band.hasOverlap || (end !== null && end - band.originalStart < 60_000);
    const start = `${shortTokyoDate.format(band.originalStart)} ${formatClock(band.originalStart, locale, withSeconds)}`;
    const endDate = end !== null && tokyoDayStart(end) !== tokyoDayStart(band.originalStart) ? `${shortTokyoDate.format(end)} ` : "";
    const period = end === null ? start : `${start} ~ ${endDate}${formatClock(end, locale, withSeconds)}`;
    const overlap = band.hasOverlap ? t.overlappingSleep : null;
    const recordStatus = band.duplicateIndex === null ? overlap : `${overlap ?? t.sleepRecords} ${band.duplicateIndex}`;
    const status = [band.ongoing ? t.duringSleep : null, recordStatus].filter(Boolean).join(" · ");
    return { band, period, status };
  });
  const axisLabels = Array.from({ length: 5 }, (_, index) => {
    if (visualization.range === "TODAY") return index === 4 ? "24" : String(index * 6).padStart(2, "0");
    return formatClock(visualization.axisFrom + index * ((visualization.axisTo - visualization.axisFrom) / 4), locale);
  });
  const rowLabel = visualization.range === "TODAY" ? t.flow : t.rollingFlow;
  return <section className="analysis-flow" aria-labelledby="analysis-flow-title">
    <div className="analysis-section-heading"><h2 id="analysis-flow-title">{rowLabel}</h2><span>{sleepEntries.length ? t.shortSleepHelp : t.tapDetail}</span></div>
    <div className={visualization.range === "TODAY" ? "flow-axis" : "flow-axis rolling-flow-axis"} aria-hidden="true"><div className="flow-axis-track">
      {axisLabels.map((label, index) => <span key={index} style={{ left: `${index * 25}%` }}>{label}</span>)}
    </div></div>
    <FlowPoints locale={locale} row="feeding" title={t.feeding} axisFrom={visualization.axisFrom} axisTo={visualization.axisTo} onEditEvent={onEditEvent}
      marks={visualization.feedingMarks.map((mark) => ({ eventId: mark.eventId, at: mark.at,
        label: mark.method !== "BOTTLE" ? t.breast : mark.milkType === "EXPRESSED_BREAST_MILK" ? t.expressedMilk : mark.milkType === "FORMULA" ? t.formula : t.bottle,
        appearance: "feeding-point " + (mark.method === "BOTTLE" ? "bottle" : "breast") }))} />
    <div className="flow-row">
      <strong>{t.sleep}</strong><div className="flow-track">
        {sleepEntries.map(({ band, period, status }) => {
          const left = percent(band.start, visualization.axisFrom, visualization.axisTo);
          const right = percent(band.end, visualization.axisFrom, visualization.axisTo);
          return <div key={band.eventId} className="flow-sleep-band" style={{ left: `${left}%`, right: `${100 - right}%` }}>
            <span aria-hidden="true" className={`flow-sleep-paint${band.ongoing ? " ongoing" : ""}`} />
            <button type="button" className="flow-sleep-target" aria-label={[t.sleep, period, status].filter(Boolean).join(" · ")} onClick={() => {
              if (!band.hasOverlap) {
                onEditEvent(band.eventId);
                return;
              }
              const list = sleepListRef.current;
              if (list) {
                list.open = true;
                list.querySelector("summary")?.focus();
              }
            }} />
          </div>;
        })}
      </div>
    </div>
    <FlowPoints locale={locale} row="diaper" title={t.diaper} axisFrom={visualization.axisFrom} axisTo={visualization.axisTo} onEditEvent={onEditEvent}
      marks={visualization.diaperMarks.map((mark) => ({ eventId: mark.eventId, at: mark.at, appearance: "diaper-point" + (mark.hasStool ? " stool" : ""),
        label: t.diaper + " · " + [mark.hasUrine ? t.urine : null, mark.hasStool ? t.stool : null].filter(Boolean).join(" + ") }))} />
    <FlowPoints locale={locale} row="food" title={t.solidFood} axisFrom={visualization.axisFrom} axisTo={visualization.axisTo} onEditEvent={onEditEvent}
      marks={visualization.solidFoodMarks.map(({ eventId, at, name }) => ({ eventId, at, appearance: "solid-food-point", label: t.solidFood + " · " + name, spoon: true }))} />
    <div className="flow-legend" aria-hidden="true"><span><i className="legend-breast" />{t.breast}</span><span><i className="legend-bottle" />{t.bottle}</span><span><i className="legend-sleep" />{t.sleep}</span>
      {sleepEntries.some(({ band }) => band.ongoing) && <span><i className="legend-sleep ongoing" />{t.duringSleep}</span>}
      <span><i className="legend-urine" />{t.urine}</span>
      <span><i className="legend-stool" />{t.stoolIncluded}</span>
      <span><SpoonIcon className="legend-solid-food" />{t.solidFood}</span>
    </div>
    {sleepEntries.length > 0 && <details className="flow-sleep-records" ref={sleepListRef}>
      <summary>{t.sleepRecords} {sleepEntries.length}{t.entries}<ChevronIcon /></summary>
      <ul>{sleepEntries.map(({ band, period, status }) => <li key={band.eventId}>
        <button type="button" onClick={() => onEditEvent(band.eventId)}>
          <span>{period}{status && <small>{status}</small>}</span><ChevronIcon />
        </button>
      </li>)}</ul>
    </details>}
    {visualization.solidFoodMarks.length > 0 && <details className="flow-solid-food-records">
      <summary>{t.solidFoodRecords} {visualization.solidFoodMarks.length}{t.entries}<ChevronIcon /></summary>
      <ul aria-label={t.solidFoodRecords}>{visualization.solidFoodMarks.map(({ eventId, name, at, note }) => <li key={eventId}>
        <button type="button" onClick={() => onEditEvent(eventId)}>
          <span>{formatClock(at, locale)} · {name}{note && <small className="solid-food-memo">{note}</small>}</span><ChevronIcon />
        </button>
      </li>)}</ul>
    </details>}
  </section>;
}

function dayStatus(day: AnalysisDay, locale: Locale) {
  if (day.isIncomplete) return copy[locale].incomplete;
  if (day.isToday) return copy[locale].inProgress;
  if (day.isPreApp) return copy[locale].beforeUse;
  if (day.isAppStartDay) return copy[locale].appStartDay;
  return null;
}

function hasPatternRecords(day: AnalysisDay) {
  return day.sleep?.records.length || day.sleepBands.length || day.feedings.length
    || day.urineMarks.length || day.stoolMarks.length || day.solidFoodMarks.length || day.supplementMarks.length;
}

function formatGap(seconds: number, locale: Locale) {
  return seconds > 0 && seconds < 60 ? copy[locale].lessThanMinute : formatHoursMinutes(Math.round(seconds / 60) * 60, locale);
}

const shortTokyoDate = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" });

function sleepPeriod(start: number, end: number, ongoing: boolean, locale: Locale) {
  const showDates = tokyoDayStart(start) !== tokyoDayStart(end);
  const point = (at: number) => `${showDates ? `${shortTokyoDate.format(at)} ` : ""}${formatClock(at, locale)}`;
  return `${point(start)} ~ ${ongoing ? copy[locale].now : point(end)}`;
}

function WeeklyCareAverages({ locale, range, averages, past, disabled }: {
  locale: Locale; range: string; averages: WeeklyAverages; past: boolean; disabled: boolean;
}) {
  const t = copy[locale];
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pointerOpenRef = useRef(false);
  const pointerCloseRef = useRef(false);
  const swipe = useRef<{ identifier: number; x: number; y: number } | null>(null);
  const classified = averages.classifiedSleep;
  const dailyNaps = classified ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(classified.napCount / classified.count) : null;
  const duration = (seconds?: number) => seconds === undefined ? "—" : formatGap(seconds, locale);
  const perNap = classified?.napCount ? classified.napSeconds * classified.count / classified.napCount : undefined;

  function finishSwipe(event: TouchEvent<HTMLDivElement>) {
    const start = swipe.current;
    swipe.current = null;
    if (!start || event.touches.length) return;
    const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === start.identifier);
    if (touch && touch.clientY - start.y >= 64 && touch.clientY - start.y > Math.abs(touch.clientX - start.x)) {
      pointerCloseRef.current = true;
      dialogRef.current?.close();
    }
  }

  return <>
    <button
      ref={openerRef}
      type="button"
      disabled={disabled}
      className="pattern-average-trigger"
      aria-haspopup="dialog"
      onPointerDown={(event) => {
        pointerOpenRef.current = true;
        event.currentTarget.dataset.pointerFocus = "true";
      }}
      onPointerCancel={() => {
        pointerOpenRef.current = false;
      }}
      onKeyDown={() => {
        pointerOpenRef.current = false;
      }}
      onBlur={(event) => {
        pointerOpenRef.current = false;
        if (!dialogRef.current?.open) delete event.currentTarget.dataset.pointerFocus;
      }}
      onClick={(event) => {
        const fromPointer = event.detail !== 0 || pointerOpenRef.current;
        pointerOpenRef.current = false;
        if (fromPointer) {
          event.currentTarget.dataset.pointerFocus = "true";
          if (closeButtonRef.current) closeButtonRef.current.dataset.pointerFocus = "true";
        } else {
          delete event.currentTarget.dataset.pointerFocus;
          if (closeButtonRef.current) delete closeButtonRef.current.dataset.pointerFocus;
        }
        pointerCloseRef.current = false;
        event.currentTarget.focus({ preventScroll: true });
        dialogRef.current?.showModal();
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
      }}
    >{t.openAverage}<ChevronIcon /></button>
    <dialog
      ref={dialogRef}
      className="pattern-average-sheet"
      aria-modal="true"
      aria-labelledby="pattern-average-title"
      onKeyDown={() => {
        pointerCloseRef.current = false;
      }}
      onClose={() => {
        swipe.current = null;
        const closedByPointer = pointerCloseRef.current;
        pointerCloseRef.current = false;
        if (closeButtonRef.current) delete closeButtonRef.current.dataset.pointerFocus;
        if (openerRef.current) {
          if (closedByPointer) openerRef.current.dataset.pointerFocus = "true";
          else delete openerRef.current.dataset.pointerFocus;
          openerRef.current.focus({ preventScroll: true });
        }
      }}
    >
      <header className="pattern-average-header">
        <div className="pattern-average-drag" onTouchStart={(event) => {
          const touch = event.touches[0];
          swipe.current = event.touches.length === 1 ? { identifier: touch.identifier, x: touch.clientX, y: touch.clientY } : null;
        }} onTouchEnd={finishSwipe} onTouchCancel={() => { swipe.current = null; }}>
          <h3 id="pattern-average-title">{t.weeklyAverage}</h3><p>{range} · {t.tokyoTime}</p>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onPointerDown={(event) => {
            event.currentTarget.dataset.pointerFocus = "true";
            pointerCloseRef.current = true;
          }}
          onPointerCancel={() => {
            pointerCloseRef.current = false;
          }}
          onBlur={(event) => {
            delete event.currentTarget.dataset.pointerFocus;
          }}
          onClick={(event) => {
            pointerCloseRef.current = event.detail !== 0 || pointerCloseRef.current;
            dialogRef.current?.close();
          }}
        >{t.close}</button>
      </header>
      <div ref={bodyRef} className="pattern-average-body">
        <p>{past ? t.pastAverageScope : t.averageScope}</p>
        <section className="pattern-average-group">
          <div className="pattern-average-value"><h4>{t.sleep}</h4><strong>{duration(averages.sleep?.seconds)}</strong></div>
          <p>{averages.sleep ? t.sleepAverage : t.noSleepSample}</p>
          <section className="pattern-average-kind">
            <h5>{sleepKindLabel("NAP", locale)}</h5>
            <dl>
              <div className="pattern-average-value"><dt>{t.dailyTotal}</dt><dd>{duration(classified?.napSeconds)}</dd></div>
              <div className="pattern-average-value"><dt>{t.dailyCount}</dt><dd>{dailyNaps === null ? "—" : `${dailyNaps}${t.times}`}</dd></div>
              <div className="pattern-average-value"><dt>{t.perNap}</dt><dd>{duration(perNap)}</dd></div>
            </dl>
          </section>
          <section className="pattern-average-kind">
            <h5>{sleepKindLabel("NIGHT", locale)}</h5>
            <dl><div className="pattern-average-value"><dt>{t.dailyTotal}</dt><dd>{duration(classified?.nightSeconds)}</dd></div></dl>
          </section>
          {averages.sleep && !classified && <p>{t.noSleepKinds}</p>}
        </section>
        <section className="pattern-average-group">
          <div className="pattern-average-value"><h4>{t.awake}</h4><strong>{duration(averages.awake?.seconds)}</strong></div>
          <p>{averages.awake ? t.awakeHelp : t.noGapSample}</p>
        </section>
        <section className="pattern-average-group">
          <div className="pattern-average-value"><h4>{t.feedingGap}</h4><strong>{duration(averages.feeding?.seconds)}</strong></div>
          {!averages.feeding && <p>{t.noGapSample}</p>}
        </section>
        <details className="pattern-average-method">
          <summary>{t.averageMethod}<ChevronIcon /></summary>
          <p>{t.averageDays}</p><p>{t.sleepByKindHelp} {t.napMethod}</p><p>{t.recordsHelp}</p>
        </details>
      </div>
    </dialog>
  </>;
}

export type WeekNavigation = {
  weeksBack: number;
  hasOlder: boolean;
  pending: boolean;
  failed: boolean;
  historical: boolean;
  onChange: (weeksBack: number) => void;
};

function WeekNotice({ days, locale, hasOlder }: { days: AnalysisDay[]; locale: Locale; hasOlder: boolean }) {
  const t = copy[locale];
  const empty = !days.some((day) => hasPatternRecords(day) || day.isIncomplete);
  if (!empty && hasOlder) return null;
  return <p className="week-notice">{empty ? t.emptyWeek : t.firstWeek}</p>;
}

export function WeeklyCarePattern({ locale, days, averages, week, onEditEvent }: {
  week: WeekNavigation;
  locale: Locale;
  days: AnalysisDay[];
  averages: WeeklyAverages;
  onEditEvent: (eventId: string) => void;
}) {
  const t = copy[locale];
  const [column, setColumn] = useState(6);
  const previousRef = useRef<HTMLButtonElement>(null);
  const last = days.at(-1);
  const first = days[0];
  const selected = days[column];
  if (!first || !last || !selected) return null;
  const past = week.weeksBack > 0;
  const unavailable = week.historical && (week.pending || week.failed);
  function returnToToday() {
    previousRef.current?.focus({ preventScroll: true });
    setColumn(6);
    week.onChange(0);
  }

  const selectedStatus = selected.isToday && selected.isIncomplete ? `${t.inProgress} · ${t.incomplete}` : dayStatus(selected, locale);
  const sleep = selected.sleep;
  const sleepRecordIds = new Set(sleep?.records.map(({ eventId }) => eventId));
  const chartOnlySleepBands = selected.sleepBands.filter(({ eventId }) => !sleepRecordIds.has(eventId));
  const hasClassifiedSleep = sleep && sleep.napSeconds + sleep.nightSeconds > 0;
  const ongoingSleep = sleep?.records.find((record) => record.ongoing);
  const sleepTotal = sleep && (sleep.seconds > 0 || sleep.records.some((record) => !record.ongoing))
    ? formatHoursMinutes(sleep.seconds, locale) : null;
  const sleepStatus = ongoingSleep ? t.duringSleep : selected.sleepBands.length ? t.sleepChartOnly : t.noRecords;
  const monthDay = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Tokyo", month: "long", day: "numeric" });
  const weekRange = `${monthDay.format(first.start)} – ${monthDay.format(last.start)}`;
  const dateLabel = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short" }).format(selected.start);

  return <section className="weekly-pattern" aria-labelledby="weekly-pattern-title">
    <div className="week-controls">
      <div className="week-head">
        <h2 id="weekly-pattern-title">{t.weeklyPattern}</h2>
        <WeeklyCareAverages locale={locale} range={weekRange} averages={averages} past={past} disabled={unavailable} />
      </div>
      <div className="week-browse" role="group" aria-label={t.weekNavigation}>
        <button ref={previousRef} type="button" className="week-step previous" aria-label={t.previousWeek}
          aria-disabled={!week.hasOlder} onClick={() => { if (week.hasOlder) week.onChange(week.weeksBack + 1); }}>
          <ChevronIcon />
        </button>
        <div className="week-period" aria-live="polite" aria-atomic="true">
          <strong>{weekRange}</strong>
          {past && <button type="button" className="week-return" onClick={returnToToday}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 1 1 2 6M4 5v6h6" /></svg>
            {t.latestWeek}
          </button>}
        </div>
        <button type="button" className="week-step next" aria-label={t.nextWeek}
          aria-disabled={!past} onClick={() => { if (past) week.onChange(week.weeksBack - 1); }}>
          <ChevronIcon />
        </button>
      </div>
    </div>
    {week.failed && <p className="week-notice" role="alert">{t.weekError}</p>}
    {!week.failed && !week.pending && past && <WeekNotice days={days} locale={locale} hasOlder={week.hasOlder} />}
    {unavailable && week.pending && <p role="status" className="week-notice">{locale === "ko" ? "기록을 불러오는 중…" : "記録を読み込み中…"}</p>}
    {!unavailable && <>
    <div className="pattern-chart" role="img" aria-label={t.patternDescription}>
      <div className="pattern-hours" aria-hidden="true">{patternHours.map((hour) => <span key={hour} style={{ top: `${percent(hour, 0, 24)}%` }}>{String(hour).padStart(2, "0")}</span>)}</div>
      <div className="pattern-columns" aria-hidden="true">
        <div className="pattern-guides">{patternHours.map((hour) => <i key={hour} className={hour % 6 === 0 ? "" : "minor"} style={{ top: `${percent(hour, 0, 24)}%` }} />)}</div>
        {days.map((day, index) => {
          const offset = (at: number) => `${percent(at, day.start, day.start + TOKYO_DAY_MS)}%`;
          const position = (start: number, end: number) => ({ top: offset(start), height: offset(day.start + end - start) });
          const status = day.isIncomplete ? t.missingDay : day.isPreApp && !hasPatternRecords(day) ? "—" : weekday(day, locale);
          const active = day.key === selected.key ? " selected" : "";
          const { pills, pairedStools, lanes } = weeklyPointLayout(day);
          const laneStyle = (kind: string, eventId: string) => {
            const lane = lanes.get(`${kind}:${eventId}`);
            return lane && { "--point-left": `${lane.percent}%`, "--point-width": `${lane.width}%` };
          };
          return <div className={`pattern-column${active}`} key={day.key} data-date={day.key} onClick={() => setColumn(index)}>
            <div className={`pattern-day${day.isIncomplete ? " incomplete" : ""}`}><strong>{Number(day.key.slice(-2))}</strong><small>{status}</small></div>
            <div className="pattern-track">
              {day.sleepBands.map((band) => <i className={`pattern-sleep${band.ongoing ? " ongoing" : ""}`} key={band.eventId} style={position(band.start, band.end)} />)}
              {day.incompleteRanges.map((range, index) => <i className="pattern-incomplete" key={index} style={position(range.start, range.end)} />)}
              {day.feedings.map((feeding) => <i className="pattern-feeding" key={feeding.eventId} style={{ "--feed-top": offset(feeding.at) } as CSSProperties} />)}
              {day.solidFoodMarks.map((mark) => <SpoonIcon className="pattern-solid-food" strokeWidth={2.2} key={mark.eventId}
                style={{ "--food-top": offset(mark.at), ...laneStyle("food", mark.eventId) } as CSSProperties} />)}
              {day.urineMarks.map((mark) => <DropIcon className="pattern-urine" key={mark.eventId}
                style={{ "--urine-top": offset(mark.at), ...laneStyle("urine", mark.eventId) } as CSSProperties} />)}
              {day.stoolMarks.map((mark) => <i className={`pattern-stool${pairedStools.has(mark.eventId) ? " paired" : ""}`} key={mark.eventId}
                style={{ "--stool-top": offset(mark.at), ...laneStyle("stool", mark.eventId) } as CSSProperties} />)}
              {pills.map((mark) => <span className={`pattern-pill${mark.paired ? " paired" : ""}${mark.at - day.start < TOKYO_DAY_MS / 32 ? " early" : ""}`} key={mark.eventId}
                style={{ "--pill-top": offset(mark.at), ...laneStyle("pill", mark.eventId) } as CSSProperties}>
                <i className="supplement-glyph" />{mark.count > 1 && <b>{mark.count}</b>}
              </span>)}
              {day.isToday && <i className="pattern-future" style={{ top: offset(day.end) }} />}
            </div>
          </div>;
        })}
      </div>
    </div>
    <div className="pattern-legend">
      <span><i className="pattern-sleep" aria-hidden="true" />{t.recordedSleep}</span>
      {days.some((day) => day.sleepBands.some(({ ongoing }) => ongoing)) && <span><i className="pattern-sleep ongoing" aria-hidden="true" />{t.duringSleep}</span>}
      <span><i className="pattern-feeding" aria-hidden="true" />{t.feedingStart}</span>
      <span><DropIcon className="pattern-urine" />{t.urine}</span>
      <span><i className="pattern-stool" aria-hidden="true" />{t.stool}</span>
      <span><SpoonIcon className="pattern-solid-food" />{t.solidFood}</span>
      <span><i className="supplement-glyph" aria-hidden="true" />{t.supplement}</span>
      <span><i className="pattern-incomplete" aria-hidden="true" />{t.incompleteRange}</span>
      {!past && <span><i className="pattern-future" aria-hidden="true" />{t.future}</span>}
    </div>
    <section id="pattern-detail" className="pattern-detail" aria-label={t.dailyRecords} aria-describedby="pattern-detail-date">
      <header className="pattern-detail-header">
        <div>
          <h3>{locale === "ko" ? `${dateLabel} 기록` : `${dateLabel}の記録`}</h3>
          <p id="pattern-detail-date">{t.tokyoTime} · 00:00–{selected.isToday ? formatClock(selected.end, locale) : "24:00"}{selectedStatus && ` · ${selectedStatus}`}</p>
        </div>
        <label className="pattern-picker">
          <span aria-hidden="true">{t.patternDate}</span>
          <select aria-label={t.patternDate} aria-controls="pattern-detail" value={selected.key} onChange={(event) => setColumn(event.target.selectedIndex)}>
            {days.map((day) => {
              const status = dayStatus(day, locale) ?? (hasPatternRecords(day) ? null : t.noRecords);
              return <option key={day.key} value={day.key}>{formatDate(day.start, locale)} ({weekday(day, locale)}){status && ` · ${status}`}</option>;
            })}
          </select><ChevronIcon />
        </label>
      </header>
      <details className="pattern-category">
        <summary>
          <strong>{t.sleep}</strong>
          <span>{sleepTotal ? <><span className="sr-only">{t.sleepTotal} </span>{sleepTotal}</> : sleepStatus}</span><ChevronIcon />
          {hasClassifiedSleep && <small>{sleepKindLabel("NAP", locale)} {formatGap(sleep.napSeconds, locale)} · {sleepKindLabel("NIGHT", locale)} {formatGap(sleep.nightSeconds, locale)}</small>}
          {ongoingSleep && <small>{sleepTotal && `${t.duringSleep} · `}{formatSleepDuration((ongoingSleep.end - ongoingSleep.start) / 1000, locale)}</small>}
        </summary>
        <div className="pattern-category-body">
          {(sleep?.records.length || selected.sleepBands.length > 0) ? <p>{t.sleepByKindHelp}</p> : null}
          {sleep?.hasOverlap && <p>{t.sleepOverlap}</p>}
          {sleep?.hasConflict && <p>{t.sleepKindConflict}</p>}
          {sleep?.records.length ? <ul aria-label={t.sleepRecords}>{sleep.records.map(({ eventId, start, end, kind, ongoing }) => <li key={eventId}>
            <button className="pattern-record" type="button" onClick={() => onEditEvent(eventId)}>
              <span>
                <strong>{ongoing ? t.duringSleep : sleepKindLabel(kind, locale)}</strong>
                <small className="pattern-sleep-period">{sleepPeriod(start, end, ongoing, locale)}</small>
              </span>
              <strong>{ongoing ? formatSleepDuration((end - start) / 1000, locale) : formatGap((end - start) / 1000, locale)}</strong>
              <b aria-hidden="true">›</b>
            </button>
          </li>)}</ul> : <p>{selected.sleepBands.length ? t.sleepOnAnotherDay : t.noSleep}</p>}
          {chartOnlySleepBands.length > 0 && <>
            <p>{t.sleepChartSpans}</p>
            <ul aria-label={t.sleepChartSpans}>{chartOnlySleepBands.map(({ eventId, start, end, ongoing }) => {
              const withSeconds = end - start < 60_000;
              const endTime = end === selected.start + TOKYO_DAY_MS ? "24:00" : formatClock(end, locale, withSeconds);
              return <li key={eventId} className="pattern-sleep-segment">
                {formatClock(start, locale, withSeconds)} ~ {endTime}{ongoing && ` · ${t.duringSleep}`}
              </li>;
            })}</ul>
          </>}
        </div>
      </details>
      <details className="pattern-category">
        <summary><strong>{t.feeding}</strong><span>{selected.feedings.length ? `${selected.feedings.length}${t.times}` : t.noRecords}</span><ChevronIcon /></summary>
        <div className="pattern-category-body">
          {selected.feedings.length ? <>
            <div className="pattern-feeding-columns" aria-hidden="true"><span>{t.feedingStartTime}</span><span>{t.previousFeedingGap}</span></div>
            <ul aria-label={t.feedingRecords}>{selected.feedings.map(({ eventId, at, detail, ongoing, gap }) => {
              const previous = gap && gap.from < selected.start && (gap.from >= selected.start - TOKYO_DAY_MS ? `${t.previousDay} ${formatClock(gap.from, locale)}` : formatDate(gap.from, locale, true));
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
                  {previous && <small>{previous}</small>}
                  {status && <small>{status}</small>}
                </span>
              </>;
              return <li key={eventId}>{editable ? <button className="pattern-record pattern-feeding-record" type="button" onClick={() => onEditEvent(eventId)}>{content}</button> : <div className="pattern-record pattern-feeding-record">{content}</div>}</li>;
            })}</ul>
          </> : <p>{t.noFeeding}</p>}
        </div>
      </details>
      <details className="pattern-category">
        <summary><strong>{t.urine}</strong><span>{selected.urineMarks.length ? `${selected.urineMarks.length}${t.entries}` : t.noRecords}</span><ChevronIcon /></summary>
        <div className="pattern-category-body">
          {selected.urineMarks.length ? <ul aria-label={t.urineRecords}>{selected.urineMarks.map(({ eventId, at, hasStool }) => <li key={eventId}>
            <button className="pattern-record" type="button" onClick={() => onEditEvent(eventId)}>
              <span><strong>{hasStool ? `${t.urine} + ${t.stool}` : t.urine}</strong></span>
              <strong>{formatClock(at, locale)}</strong><b aria-hidden="true">›</b>
            </button>
          </li>)}</ul> : <p>{t.noRecords}</p>}
        </div>
      </details>
      <details className="pattern-category">
        <summary><strong>{t.stool}</strong><span>{selected.stoolMarks.length ? `${selected.stoolMarks.length}${t.entries}` : t.noRecords}</span><ChevronIcon /></summary>
        <div className="pattern-category-body">
          {selected.stoolMarks.length ? <ul aria-label={t.stoolRecords}>{selected.stoolMarks.map(({ eventId, at, hasUrine }) => <li key={eventId}>
            <button className="pattern-record" type="button" onClick={() => onEditEvent(eventId)}>
              <span><strong>{formatClock(at, locale)}</strong><small>{hasUrine ? `${t.urine} + ${t.stool}` : t.stool}</small></span>
              <b aria-hidden="true">›</b>
            </button>
          </li>)}</ul> : <p>{t.noRecords}</p>}
        </div>
      </details>
      <details className="pattern-category">
        <summary><strong>{t.solidFood}</strong><span>{selected.solidFoodMarks.length ? `${selected.solidFoodMarks.length}${t.times}` : t.noRecords}</span><ChevronIcon /></summary>
        <div className="pattern-category-body">
          {selected.solidFoodMarks.length ? <ul aria-label={t.solidFoodRecords}>{selected.solidFoodMarks.map(({ eventId, at, name, note }) => <li key={eventId}>
            <button className="pattern-record pattern-solid-food-record" type="button" onClick={() => onEditEvent(eventId)}>
              <span><strong>{name}</strong>{note && <small className="solid-food-memo">{note}</small>}</span>
              <strong>{formatClock(at, locale)}</strong><b aria-hidden="true">›</b>
            </button>
          </li>)}</ul> : <p>{t.noRecords}</p>}
        </div>
      </details>
      <details className="pattern-category">
        <summary><strong>{t.supplement}</strong><span>{selected.supplementMarks.length ? `${selected.supplementMarks.length}${t.times}` : t.noRecords}</span><ChevronIcon /></summary>
        <div className="pattern-category-body">
          {selected.supplementMarks.length ? <ul aria-label={t.supplementRecords}>{selected.supplementMarks.map(({ eventId, at, name }) => <li key={eventId}>
            <button className="pattern-record pattern-supplement-record" type="button" onClick={() => onEditEvent(eventId)}>
              <span><strong>{name}</strong></span><strong>{formatClock(at, locale)}</strong><b aria-hidden="true">›</b>
            </button>
          </li>)}</ul> : <p>{t.noRecords}</p>}
        </div>
      </details>
    </section>
    </>}
  </section>;
}

export function buildVisualization(snapshot: CareSnapshot, baby: Baby, range: AnalysisRange, now: number, weeksBack: number) {
  return createAnalysisVisualization(snapshot, baby, range, now, weeksBack);
}
