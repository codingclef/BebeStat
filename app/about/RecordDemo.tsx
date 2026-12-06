import { useEffect, useRef, useState } from "react";
import { BottleIcon, ChevronIcon, DiaperIcon, MoonIcon } from "@/components/Icons";
import type { Locale } from "@/lib/domain";
import { DEFAULT_FEEDING_INTERVALS } from "@/lib/next-feeding";
import { aboutCopy } from "./about-copy";
import { morningBottle, morningRecords, newBottle, priorWeek, sampleNow, sampleToday, type SampleRecord } from "./about-record-sample";
import styles from "./about.module.css";

type AboutCopy = (typeof aboutCopy)[Locale];
type Period = "today" | "week";

const hours = ["00", "06", "12", "18", "24"];
const kinds = ["sleep", "feed", "stool", "supplement"] as const;
const chartMarks = {
  sleep: styles.sleepBar,
  feed: styles.feedingMark,
  stool: `${styles.sticker} pattern-stool`,
  supplement: `${styles.sticker} ${styles.supplement}`,
};
const timelineIcons = { feed: BottleIcon, sleep: MoonIcon, stool: DiaperIcon };

function minutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function clock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function percentOfDay(minutes: number) {
  return `${minutes / 1440 * 100}%`;
}

function TimelineRow({ record, copy, detailsRef }: {
  record: SampleRecord;
  copy: AboutCopy;
  detailsRef?: React.Ref<HTMLDetailsElement>;
}) {
  const Icon = timelineIcons[record.kind];
  const label = copy.events[record.kind];
  return (
    <details className={styles.recordRow} data-kind={record.kind} ref={detailsRef}>
      <summary>
        <span className={styles.recordMark}><Icon /></span>
        <time>{record.time}</time>
        <span className={styles.recordText}><strong>{label.title}</strong><small>{label.detail}</small></span>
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
  const week = [...priorWeek, today].map((day, index) => ({
    ...day,
    label: `${day.date} (${copy.days[index]})`,
    isToday: day === today,
    records: { ...day, sleep: day.sleep.map(([start, end]) => `${start}–${end}`) },
  }));
  const selected = week[selectedIndex];

  return (
    <section hidden={!visible} aria-labelledby="about-week-title">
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
              day.records[kind].length ? [`${copy.chartLabels[kind]} ${day.records[kind].join(", ")}`] : [],
            )].join(" · ");

            return (
              <div className={styles.chartDay} data-selected={index === selectedIndex} key={day.date} role="img" aria-label={description}>
                <div className={styles.dayLabel} aria-hidden="true">
                  <strong>{day.date.split("/")[1]}</strong><span>{copy.days[index]}</span>
                </div>
                <div className={styles.chartTrack} aria-hidden="true">
                  {day.sleep.map(([start, end]) => (
                    <span
                      key={start}
                      className={styles.sleepBar}
                      style={{ top: percentOfDay(minutes(start)), height: percentOfDay(minutes(end) - minutes(start)) }}
                    />
                  ))}
                  {day.isToday && <span className={styles.future} style={{ top: percentOfDay(minutes(sampleNow)) }} />}
                  {(["feed", "stool", "supplement"] as const).map((kind) => day[kind].map((time) => (
                    <span key={`${kind}-${time}`} className={chartMarks[kind]} style={{ top: percentOfDay(minutes(time)) }} />
                  )))}
                </div>
              </div>
            );
          })}
        </div>
      </figure>
      <div className={styles.chartLegend}>
        {kinds.map((kind) => <span key={kind}><i className={chartMarks[kind]} aria-hidden="true" />{copy.chartLabels[kind]}</span>)}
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
            <details key={kind} className={styles.breakdown}>
              <summary>
                <strong>{copy.chartLabels[kind]}</strong>
                <span>{records.length ? `${records.length}${copy.recordCount}` : copy.noRecords}</span>
                <ChevronIcon className={styles.chevron} />
              </summary>
              {records.length
                ? <ul>{records.map((record) => <li key={record}>{record}</li>)}</ul>
                : <p>{copy.noRecords}</p>}
            </details>
          );
        })}
      </div>
    </section>
  );
}

export function RecordDemo({ locale }: { locale: Locale }) {
  const [added, setAdded] = useState(false);
  const [period, setPeriod] = useState<Period>("today");
  const newRecord = useRef<HTMLDetailsElement>(null);
  const copy = aboutCopy[locale];
  const history = added ? [newBottle, ...morningRecords] : morningRecords;
  const latestBottle = added ? newBottle : morningBottle;

  useEffect(() => {
    if (added && newRecord.current) {
      newRecord.current.open = true;
      newRecord.current.querySelector("summary")?.focus();
    }
  }, [added]);

  return (
    <div className={styles.demo}>
      <header><h3>{copy.day}</h3><small>{copy.sampleRecord}</small></header>
      <div className={styles.forecast}>
        <div><b>{copy.nextFeeding}</b><small>{copy.estimate}</small></div>
        <strong aria-live="polite">{clock(minutes(latestBottle.time) + DEFAULT_FEEDING_INTERVALS.formulaMinutes)}</strong>
      </div>
      <button
        className={`${styles.button} ${styles.recordButton}`}
        type="button"
        disabled={added}
        onClick={() => { setAdded(true); setPeriod("today"); }}
      >
        {added ? copy.saved : copy.save}
      </button>
      <div className={`${styles.tabs} ${styles.period}`} role="group" aria-label={copy.period}>
        {(["today", "week"] as const).map((option) => (
          <button key={option} type="button" aria-pressed={period === option} onClick={() => setPeriod(option)}>
            {copy.periods[option]}
          </button>
        ))}
      </div>
      <section hidden={period !== "today"} aria-labelledby="about-timeline-title">
        <h3 className={styles.timelineHeading} id="about-timeline-title">
          {copy.timeline}<small>{copy.periods.today}</small>
        </h3>
        {history.map((record) => (
          <TimelineRow key={record.time} record={record} copy={copy} detailsRef={record === newBottle ? newRecord : undefined} />
        ))}
      </section>
      <SampleWeek added={added} copy={copy} visible={period === "week"} />
    </div>
  );
}
