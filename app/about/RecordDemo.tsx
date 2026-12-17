import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { AnalysisIcon, BottleIcon, ChevronIcon, DiaperIcon, HomeIcon, MoonIcon, SpoonIcon } from "@/components/Icons";
import type { Locale } from "@/lib/domain";
import { DEFAULT_FEEDING_INTERVALS } from "@/lib/next-feeding";
import { aboutCopy } from "./about-copy";
import { morningBottle, morningRecords, newBottle, nights, priorWeek, sampleLastWake, sampleNow, sampleToday, type SampleRecord } from "./about-record-sample";
import styles from "./about.module.css";

type AboutCopy = (typeof aboutCopy)[Locale];
export type DemoView = "home" | "analysis";

const hours = ["00", "06", "12", "18", "24"];
const kinds = ["sleep", "feed", "stool", "solidFood", "supplement"] as const;
const chartMarks = {
  sleep: styles.sleepBar,
  feed: styles.feedingMark,
  stool: styles.stool,
  solidFood: styles.food,
  supplement: styles.pill,
};
const views = ["home", "analysis"] as const;
const viewIcons = { home: HomeIcon, analysis: AnalysisIcon };
const timelineIcons = { feed: BottleIcon, sleep: MoonIcon, stool: DiaperIcon };

function minutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}
function clock(at: number) {
  return String(Math.floor(at / 60)).padStart(2, "0") + ":" + String(at % 60).padStart(2, "0");
}
function percentOfDay(at: number) {
  return at / 1440 * 100 + "%";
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
  const label = copy.events[record.kind];
  return (
    <details className={styles.recordRow} data-kind={record.kind} ref={detailsRef}>
      <summary>
        <span className={styles.recordMark}><Icon /></span>
        <time dateTime={record.time}>{record.time}</time>
        <span className={styles.recordText}><strong>{label.title}</strong><small>{label.detail}</small></span>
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

function SampleWeek({ added, copy, visible }: { added: boolean; copy: AboutCopy; visible: boolean }) {
  const [selectedIndex, setSelectedIndex] = useState(priorWeek.length);
  const today = added ? { ...sampleToday, feed: [...sampleToday.feed, newBottle.time] } : sampleToday;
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

export function RecordDemo({ locale, view, setView }: { locale: Locale; view: DemoView; setView: (view: DemoView) => void }) {
  const [added, setAdded] = useState(false);
  const newRecord = useRef<HTMLDetailsElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const copy = aboutCopy[locale];
  const history = added ? [newBottle, ...morningRecords] : morningRecords;
  const latestBottle = added ? newBottle : morningBottle;
  const awake = minutes(sampleNow) - minutes(sampleLastWake);

  useEffect(() => {
    if (added && newRecord.current) {
      newRecord.current.open = true;
      newRecord.current.querySelector("summary")?.focus();
    }
  }, [added]);

  function changeTab(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "home" : event.key === "End" ? "analysis" : view === "home" ? "analysis" : "home";
    setView(next);
    tabs.current?.querySelector<HTMLButtonElement>("#about-" + next + "-tab")?.focus();
  }

  return (
    <section className={styles.demo} id="record" aria-labelledby="about-demo-title" tabIndex={-1}>
      <span id="analysis" className={styles.demoAnchor} aria-hidden="true" />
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
        <div className={styles.wake}>
          <span>{copy.lastWake} <time dateTime={sampleLastWake}>{sampleLastWake}</time></span>
          <span>{copy.awake(Math.floor(awake / 60), awake % 60)}</span>
        </div>
        <button className={styles.button + " " + styles.recordButton} type="button" disabled={added} onClick={() => setAdded(true)}>
          {added ? copy.saved : copy.save}
        </button>
        <h3 className={styles.timelineHeading}>{copy.timeline}</h3>
        {history.map((record) => (
          <TimelineRow key={record.time} record={record} copy={copy} detailsRef={record === newBottle ? newRecord : undefined} />
        ))}
      </section>
      <SampleWeek added={added} copy={copy} visible={view === "analysis"} />
    </section>
  );
}
