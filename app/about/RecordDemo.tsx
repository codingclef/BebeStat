import { useEffect, useRef, useState, type KeyboardEvent, type Ref, type SVGProps } from "react";
import { AnalysisIcon, BottleIcon, ChevronIcon, DiaperIcon, DropIcon, HomeIcon, MoonIcon, SpoonIcon } from "@/components/Icons";
import type { Locale } from "@/lib/domain";
import { whoReferenceAtMonth, whoReferenceCurve, type GrowthMetric } from "@/lib/growth-standards";
import { DEFAULT_FEEDING_INTERVALS } from "@/lib/next-feeding";
import { aboutCopy } from "./about-copy";
import {
  morningBottle,
  morningRecords,
  newBottle,
  newNap,
  nights,
  priorWeek,
  quickAddRecords,
  SAMPLE_GROWTH_MAX_MONTH,
  sampleGrowthPoints,
  sampleLastWake,
  sampleNow,
  sampleToday,
  type QuickAddId,
  type SampleRecord,
} from "./about-record-sample";
import styles from "./about.module.css";

type AboutCopy = (typeof aboutCopy)[Locale];
export type DemoView = "home" | "analysis" | "growth";

const hours = ["00", "06", "12", "18", "24"];
const kinds = ["sleep", "feed", "stool", "solidFood", "supplement"] as const;
const chartMarks = {
  sleep: styles.sleepBar,
  feed: styles.feedingMark,
  stool: styles.stool,
  solidFood: styles.food,
  supplement: styles.pill,
};
const views = ["home", "analysis", "growth"] as const;
const quickAddOrder: readonly QuickAddId[] = ["bottle", "urine", "nap"];

function GrowthTrendIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M4 19h16" />
      <path d="M4 16 9.5 11.5 13.5 13.5 20 6" />
      <path d="M16 6h4v4" />
    </svg>
  );
}

const viewIcons = { home: HomeIcon, analysis: AnalysisIcon, growth: GrowthTrendIcon };
const timelineIcons = { feed: BottleIcon, sleep: MoonIcon, stool: DiaperIcon, urine: DropIcon };

function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}
function clock(at: number) {
  return String(Math.floor(at / 60)).padStart(2, "0") + ":" + String(at % 60).padStart(2, "0");
}
function percentOfDay(at: number) {
  return (at / 1440) * 100 + "%";
}
function nightLabel(night: (typeof nights)[number], copy: AboutCopy) {
  return night.startDate + " " + night.start + "–" + night.endDate + " " + night.end + " · " + copy.nightSleep;
}
function PointGlyph({ kind }: { kind: "stool" | "solidFood" | "supplement" }) {
  if (kind === "solidFood") return <SpoonIcon className={chartMarks.solidFood + " pattern-solid-food"} strokeWidth={2.2} />;
  if (kind === "supplement") return <span className={chartMarks.supplement}><i className="supplement-glyph" /></span>;
  return <i className={chartMarks.stool + " pattern-stool"} />;
}

function TimelineRow({ record, copy, detailsRef }: {
  record: SampleRecord;
  copy: AboutCopy;
  detailsRef?: Ref<HTMLDetailsElement>;
}) {
  const Icon = timelineIcons[record.kind];
  const title = copy.events[record.kind].title;
  const detail = record.kind === "sleep"
    ? copy.events.sleep.detail(minutes(record.end) - minutes(record.time))
    : copy.events[record.kind].detail;
  return (
    <details className={styles.recordRow} data-kind={record.kind} data-record-id={record.id} ref={detailsRef}>
      <summary>
        <span className={styles.recordMark}><Icon /></span>
        <time dateTime={record.time}>{record.time}</time>
        <span className={styles.recordText}><strong>{title}</strong><small>{detail}</small></span>
        <span className={styles.recordAuthor}>{copy.parents[record.parent]}</span>
        <ChevronIcon className={styles.chevron} />
      </summary>
      <dl className={styles.recordInfo}>
        <div><dt>{record.kind === "sleep" ? copy.recordStart : copy.recordTime}</dt><dd>{record.time}</dd></div>
        {record.kind === "sleep" && <div><dt>{copy.recordEnd}</dt><dd>{record.end}</dd></div>}
        <div><dt>{copy.recordAuthor}</dt><dd>{copy.parents[record.parent]}</dd></div>
      </dl>
    </details>
  );
}

function SampleWeek({ bottleAdded, napAdded, copy, visible }: {
  bottleAdded: boolean;
  napAdded: boolean;
  copy: AboutCopy;
  visible: boolean;
}) {
  const [selectedIndex, setSelectedIndex] = useState(priorWeek.length);
  const today = {
    ...sampleToday,
    feed: bottleAdded ? [...sampleToday.feed, newBottle.time] : sampleToday.feed,
    naps: napAdded ? [...sampleToday.naps, [newNap.time, newNap.end] as const] : sampleToday.naps,
  };
  const week = [...priorWeek, today].map((day, index) => {
    const ended = nights.find((night) => night.endDate === day.date);
    const continues = nights.find((night) => night.startDate === day.date);
    const naps = day.naps.map(([start, end]) => ({ id: "nap-" + start, start, end, edge: undefined }));
    const bands = [...naps,
      ...(ended ? [{ id: ended.id, start: "00:00", end: ended.end, edge: "start" }] : []),
      ...(continues ? [{ id: continues.id, start: continues.start, end: "24:00", edge: "end" }] : []),
    ];
    const sleep = [...(ended ? [nightLabel(ended, copy)] : []), ...day.naps.map(([start, end]) => start + "–" + end + " · " + copy.napSleep)];
    const solidFood = day.solidFood ?? [];
    const points = new Map<string, ("stool" | "solidFood" | "supplement")[]>();
    const append = (time: string, kind: "stool" | "solidFood" | "supplement") => {
      points.set(time, [...(points.get(time) ?? []), kind]);
    };
    day.stool.forEach((time) => append(time, "stool"));
    solidFood.forEach(({ time }) => append(time, "solidFood"));
    day.supplement.forEach((time) => append(time, "supplement"));
    return {
      ...day,
      label: day.date + " (" + copy.days[index] + ")",
      isToday: day === today,
      bands,
      continues,
      points,
      records: { sleep, feed: day.feed, stool: day.stool, supplement: day.supplement, solidFood: solidFood.map(({ time, example }) => time + " · " + copy.foodExamples[example]) },
    };
  });
  const selected = week[selectedIndex];

  return (
    <section id="about-analysis-panel" role="tabpanel" aria-labelledby="about-analysis-tab" hidden={!visible} tabIndex={0}>
      <div className={styles.weekHeading}>
        <h3 id="about-week-title">{copy.weekPattern}</h3><small>{week[0].date}–{today.date}</small>
      </div>
      <figure className={styles.chart} aria-labelledby="about-week-title">
        <div className={styles.chartAxis} aria-hidden="true">
          {hours.map((hour) => <span key={hour} style={{ top: percentOfDay(Number(hour) * 60) }}>{hour}</span>)}
        </div>
        <div className={styles.chartGrid}>
          {week.map((day, index) => {
            const description = [day.label, ...kinds.flatMap((kind) =>
              day.records[kind].length ? [copy.chartLabels[kind] + " " + day.records[kind].join(", ")] : [],
            ), ...(day.continues ? [copy.overnightNext + " " + nightLabel(day.continues, copy)] : [])].join(" · ");
            return (
              <div className={styles.chartDay} data-selected={index === selectedIndex} data-date={day.date} key={day.date} role="img" aria-label={description}>
                <div className={styles.dayLabel} aria-hidden="true">
                  <strong>{day.date.split("/")[1]}</strong><span>{copy.days[index]}</span>
                </div>
                <div className={styles.chartTrack} aria-hidden="true">
                  {day.isToday && <span className={styles.future} style={{ top: percentOfDay(minutes(sampleNow)) }} />}
                  {day.bands.map(({ id, start, end, edge }) => (
                    <span key={id} className={styles.sleepBar} data-sleep={id} data-edge={edge}
                      style={{ top: percentOfDay(minutes(start)), height: percentOfDay(minutes(end) - minutes(start)) }} />
                  ))}
                  {day.feed.map((time) => (
                    <span key={time} className={chartMarks.feed} data-feed={time} style={{ top: percentOfDay(minutes(time)) }} />
                  ))}
                  {[...day.points].map(([time, points]) => (
                    <span className={styles.pointRow} key={time} data-points={time} data-near-feed={points.length === 1 && day.feed.some((feed) => Math.abs(minutes(feed) - minutes(time)) < 28)} style={{ top: percentOfDay(minutes(time)) }}>
                      {points.map((kind) => <span key={kind} data-point={kind}><PointGlyph kind={kind} /></span>)}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </figure>
      <div className={styles.chartLegend}>
        {kinds.map((kind) => <span key={kind}><i className={styles.legendMark} aria-hidden="true">
          {kind === "sleep" || kind === "feed" ? <i className={chartMarks[kind]} /> : <PointGlyph kind={kind} />}
        </i>{copy.chartLabels[kind]}</span>)}
      </div>
      <div className={styles.detailHeading}>
        <div>
          <h3>{selected.label}{copy.dateRecordSuffix}</h3>
          <small>{copy.tokyoTime} · 00:00–{selected.isToday ? sampleNow : "24:00"}</small>
        </div>
        <select aria-label={copy.datePicker} value={selectedIndex} onChange={(event) => setSelectedIndex(Number(event.target.value))}>
          {week.map((day, index) => <option key={day.date} value={index}>{day.label}</option>)}
        </select>
      </div>
      <div className={styles.dateDetails} key={selected.date}>
        {kinds.map((kind) => {
          const records = selected.records[kind];
          return (
            <details key={kind} className={styles.breakdown} data-breakdown={kind}>
              <summary>
                <strong>{copy.chartLabels[kind]}</strong>
                <span>{records.length ? records.length + copy.recordCount : copy.noRecords}</span>
                <ChevronIcon className={styles.chevron} />
              </summary>
              {records.length
                ? <ul>{records.map((record) => <li key={record}>{record}</li>)}</ul>
                : <p>{copy.noRecords}</p>}
              {kind === "sleep" && selected.continues && (
                <p className={styles.carry}>{copy.overnightNext} · {nightLabel(selected.continues, copy)}</p>
              )}
            </details>
          );
        })}
      </div>
    </section>
  );
}

function formatGrowthValue(metric: GrowthMetric, raw: number) {
  return metric === "WEIGHT" ? `${(raw / 1000).toFixed(2)} kg` : `${(raw / 10).toFixed(1)} cm`;
}

function formatGrowthAxis(metric: GrowthMetric, raw: number) {
  return metric === "WEIGHT" ? `${(raw / 1000).toFixed(0)}kg` : `${Math.round(raw / 10)}cm`;
}

function formatWhoSummary(metric: GrowthMetric, p3: number, p50: number, p97: number, copy: AboutCopy) {
  if (metric === "WEIGHT") {
    return `${copy.growthRefPrefix}: ${(p3 / 1000).toFixed(1)}–${(p97 / 1000).toFixed(1)}kg (${copy.growthMedianPrefix} ${(p50 / 1000).toFixed(1)}kg)`;
  }
  return `${copy.growthRefPrefix}: ${(p3 / 10).toFixed(1)}–${(p97 / 10).toFixed(1)}cm (${copy.growthMedianPrefix} ${(p50 / 10).toFixed(1)}cm)`;
}

function SampleGrowthChart({ copy, visible }: { copy: AboutCopy; visible: boolean }) {
  const [metric, setMetric] = useState<GrowthMetric>("WEIGHT");
  const [sex, setSex] = useState<"MALE" | "FEMALE">("MALE");
  const [selectedMonth, setSelectedMonth] = useState<number>(sampleGrowthPoints[sampleGrowthPoints.length - 1].ageMonths);

  const curve = whoReferenceCurve(metric, sex, 0, SAMPLE_GROWTH_MAX_MONTH);
  const selectedPoint = sampleGrowthPoints.find((point) => point.ageMonths === selectedMonth) ?? sampleGrowthPoints[sampleGrowthPoints.length - 1];
  const selectedValue = metric === "WEIGHT" ? selectedPoint.weightG : selectedPoint.heightMm;
  const selectedWho = whoReferenceAtMonth(metric, sex, selectedPoint.ageMonths);

  const minVal = metric === "WEIGHT" ? 2000 : 440;
  const maxVal = metric === "WEIGHT" ? 10500 : 740;
  const yTicks = metric === "WEIGHT" ? [2000, 4000, 6000, 8000, 10000] : [450, 520, 590, 660, 730];
  const xTicks = [0, 1, 2, 3, 4, 5, 6];

  const width = 420;
  const height = 200;
  const padL = 44;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toX = (month: number) => padL + (month / SAMPLE_GROWTH_MAX_MONTH) * plotW;
  const toY = (raw: number) => padT + (1 - (raw - minVal) / (maxVal - minVal)) * plotH;

  const bandPolygon = [
    ...curve.map((row) => `${toX(row.ageMonths).toFixed(1)},${toY(row.p97).toFixed(1)}`),
    ...[...curve].reverse().map((row) => `${toX(row.ageMonths).toFixed(1)},${toY(row.p3).toFixed(1)}`),
  ].join(" ");
  const medianPoints = curve.map((row) => `${toX(row.ageMonths).toFixed(1)},${toY(row.p50).toFixed(1)}`).join(" ");
  const samplePolyline = sampleGrowthPoints
    .map((point) => `${toX(point.ageMonths).toFixed(1)},${toY(metric === "WEIGHT" ? point.weightG : point.heightMm).toFixed(1)}`)
    .join(" ");

  return (
    <section id="about-growth-panel" role="tabpanel" aria-labelledby="about-growth-tab" hidden={!visible} tabIndex={0}>
      <div className={styles.weekHeading}>
        <h3 id="about-growth-title">{copy.growthHeading}</h3>
        <small>{copy.growthSampleRange}</small>
      </div>
      <div className={styles.growthControls}>
        <div className={styles.miniToggle} role="group" aria-label={copy.growthMetricGroup}>
          {(["WEIGHT", "HEIGHT"] as const).map((option) => (
            <button key={option} type="button" aria-pressed={metric === option} onClick={() => setMetric(option)}>
              {copy.growthMetrics[option]}
            </button>
          ))}
        </div>
        <div className={styles.miniToggle} role="group" aria-label={copy.growthSexGroup}>
          {(["MALE", "FEMALE"] as const).map((option) => (
            <button key={option} type="button" aria-pressed={sex === option} onClick={() => setSex(option)}>
              {copy.growthSexes[option]}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.growthSummary} aria-live="polite">
        <div>
          <b>{copy.growthAge(selectedPoint.ageMonths)}</b>
          {selectedWho && <small>{formatWhoSummary(metric, selectedWho.p3, selectedWho.p50, selectedWho.p97, copy)}</small>}
        </div>
        <strong>{formatGrowthValue(metric, selectedValue)}</strong>
      </div>

      <figure className={styles.growthFigure} aria-labelledby="about-growth-title">
        <svg viewBox={`0 0 ${width} ${height}`} className={styles.growthSvg} role="img" aria-label={`${copy.growthHeading} · ${copy.growthMetrics[metric]} · ${copy.growthSexes[sex]}`}>
          {yTicks.map((tick) => (
            <g key={tick}>
              <line x1={padL} y1={toY(tick)} x2={width - padR} y2={toY(tick)} className={styles.growthGridLine} />
              <text x={padL - 6} y={toY(tick) + 3.5} textAnchor="end" className={styles.growthAxisText}>{formatGrowthAxis(metric, tick)}</text>
            </g>
          ))}
          {xTicks.map((month) => (
            <text key={month} x={toX(month)} y={height - 7} textAnchor="middle" className={styles.growthAxisText}>
              {copy.growthAxisMonth(month)}
            </text>
          ))}
          <polygon points={bandPolygon} className={styles.growthBand} />
          <polyline points={medianPoints} className={styles.growthMedian} />
          <polyline points={samplePolyline} className={styles.growthLine} />
          {sampleGrowthPoints.map((point) => {
            const raw = metric === "WEIGHT" ? point.weightG : point.heightMm;
            const active = point.ageMonths === selectedPoint.ageMonths;
            return (
              <circle
                key={point.ageMonths}
                cx={toX(point.ageMonths)}
                cy={toY(raw)}
                r={active ? 5.5 : 3.8}
                className={active ? styles.growthDotActive : styles.growthDot}
                onClick={() => setSelectedMonth(point.ageMonths)}
              />
            );
          })}
        </svg>
      </figure>

      <div className={styles.growthLegend}>
        <span><i className={styles.growthLegendDot} aria-hidden="true" />{copy.growthLegend.actual}</span>
        <span><i className={styles.growthLegendBand} aria-hidden="true" />{copy.growthLegend.band}</span>
        <span><i className={styles.growthLegendMedian} aria-hidden="true" />{copy.growthLegend.median}</span>
      </div>

      <div className={styles.monthPicker} role="group" aria-label={copy.growthPointSelect}>
        {sampleGrowthPoints.map((point) => (
          <button
            key={point.ageMonths}
            type="button"
            aria-pressed={point.ageMonths === selectedPoint.ageMonths}
            onClick={() => setSelectedMonth(point.ageMonths)}
          >
            {copy.growthMonthChip(point.ageMonths)}
          </button>
        ))}
      </div>

      <p className={styles.growthDisclaimer}>{copy.growthDisclaimer}</p>
    </section>
  );
}

export function RecordDemo({ locale, view, setView }: { locale: Locale; view: DemoView; setView: (view: DemoView) => void }) {
  const [addedIds, setAddedIds] = useState<QuickAddId[]>([]);
  const [lastAddedId, setLastAddedId] = useState<QuickAddId | null>(null);
  const lastAddedRef = useRef<HTMLDetailsElement>(null);
  const firstQuickAddRef = useRef<HTMLButtonElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const copy = aboutCopy[locale];

  const bottleAdded = addedIds.includes("bottle");
  const napAdded = addedIds.includes("nap");
  const history = [...addedIds.map((id) => quickAddRecords[id]), ...morningRecords]
    .sort((a, b) => minutes(b.time) - minutes(a.time));

  const latestBottle = bottleAdded ? newBottle : morningBottle;
  const lastWake = napAdded ? newNap.end : sampleLastWake;
  const awake = minutes(sampleNow) - minutes(lastWake);

  useEffect(() => {
    if (lastAddedId && lastAddedRef.current) {
      lastAddedRef.current.open = true;
      lastAddedRef.current.querySelector("summary")?.focus();
    }
  }, [lastAddedId]);

  function addSample(id: QuickAddId) {
    if (addedIds.includes(id)) return;
    setAddedIds((current) => [...current, id]);
    setLastAddedId(id);
  }

  function resetSamples() {
    setAddedIds([]);
    setLastAddedId(null);
    window.requestAnimationFrame(() => firstQuickAddRef.current?.focus({ preventScroll: true }));
  }

  function changeTab(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = views.indexOf(view);
    const next = event.key === "Home"
      ? views[0]
      : event.key === "End"
        ? views[views.length - 1]
        : event.key === "ArrowRight"
          ? views[(currentIndex + 1) % views.length]
          : views[(currentIndex - 1 + views.length) % views.length];
    setView(next);
    tabs.current?.querySelector<HTMLButtonElement>("#about-" + next + "-tab")?.focus();
  }

  return (
    <section className={styles.demo} id="record" aria-labelledby="about-demo-title" tabIndex={-1}>
      <span id="analysis" className={styles.demoAnchor} aria-hidden="true" />
      <span id="growth" className={styles.demoAnchor} aria-hidden="true" />
      <header><h2 id="about-demo-title">{copy.preview}</h2><small>{copy.sampleRecord}</small></header>
      <div className={styles.tabs + " " + styles.period} role="tablist" aria-labelledby="about-demo-title" ref={tabs}>
        {views.map((option) => {
          const Icon = viewIcons[option];
          return (
            <button key={option} type="button" id={"about-" + option + "-tab"} role="tab"
              aria-controls={"about-" + option + "-panel"} aria-selected={view === option} tabIndex={view === option ? 0 : -1}
              onClick={() => setView(option)} onKeyDown={changeTab}>
              <Icon />{copy.views[option]}
            </button>
          );
        })}
      </div>
      <section id="about-home-panel" role="tabpanel" aria-labelledby="about-home-tab" hidden={view !== "home"} tabIndex={0}>
        <div className={styles.forecast}>
          <div><b>{copy.nextFeeding}</b><small>{copy.estimate}</small></div>
          <strong aria-live="polite">{clock(minutes(latestBottle.time) + DEFAULT_FEEDING_INTERVALS.formulaMinutes)}</strong>
        </div>
        <div className={styles.wake} aria-live="polite">
          <span>{copy.lastWake} <time dateTime={lastWake}>{lastWake}</time></span>
          <span>{copy.awake(Math.floor(awake / 60), awake % 60)}</span>
        </div>
        <div className={styles.quickAddGrid} role="group" aria-label={copy.quickActionsLabel}>
          {quickAddOrder.map((id, index) => {
            const done = addedIds.includes(id);
            return (
              <button
                key={id}
                ref={index === 0 ? firstQuickAddRef : undefined}
                className={styles.quickAddButton}
                type="button"
                disabled={done}
                onClick={() => addSample(id)}
              >
                {done ? copy.quickAdd[id].done : copy.quickAdd[id].idle}
              </button>
            );
          })}
        </div>
        <div className={styles.timelineHeading}>
          <h3>{copy.timeline}</h3>
          {addedIds.length > 0 && (
            <button type="button" className={styles.resetButton} onClick={resetSamples}>
              {copy.resetDemo}
            </button>
          )}
        </div>
        {history.map((record) => (
          <TimelineRow
            key={record.id}
            record={record}
            copy={copy}
            detailsRef={record.id === lastAddedId ? lastAddedRef : undefined}
          />
        ))}
      </section>
      <SampleWeek bottleAdded={bottleAdded} napAdded={napAdded} copy={copy} visible={view === "analysis"} />
      <SampleGrowthChart copy={copy} visible={view === "growth"} />
    </section>
  );
}
