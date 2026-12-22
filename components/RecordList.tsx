"use client";

import type { CareEvent, FamilyRecorder, Locale } from "@/lib/domain";
import { familyRecorderLabel } from "@/lib/family-recorder";
import { recordingIncompleteEventRange } from "@/lib/recording-quality";
import { timelineNapNumbers } from "@/lib/sleep-kind";
import { formatClock, localDateKey, timelineDateLabel } from "@/lib/time";
import { ExtraRecordIcon } from "./ExtraRecordSheet";
import { BottleIcon, ChevronIcon, ClockIcon, DiaperIcon, MoonIcon, PlusIcon } from "./Icons";
import { appCopy, recordCopy, type EventMaps } from "./record-display";

export function EmptyRecords({ locale }: { locale: Locale }) {
  return <div className="empty-records"><ClockIcon /><strong>{appCopy[locale].noRecords}</strong><span>{appCopy[locale].noRecordsHelp}</span></div>;
}

export function RecordList({
  events,
  locale,
  maps,
  familyRecorders,
  localOnly,
  expandedRecord,
  setExpandedRecord,
  onEdit,
  now,
  detailed = false,
}: {
  events: CareEvent[];
  locale: Locale;
  maps: EventMaps;
  familyRecorders: FamilyRecorder[];
  localOnly: boolean;
  expandedRecord: string | null;
  setExpandedRecord: (id: string | null) => void;
  onEdit: (id: string) => void;
  now: number;
  detailed?: boolean;
}) {
  const t = appCopy[locale];
  const napNumbers = detailed ? timelineNapNumbers(events) : undefined;
  return (
    <div className="record-list">
      {events.map((event) => {
        const display = recordCopy(event, locale, maps, now);
        const isExpanded = expandedRecord === event.id;
        const { occurredAt } = event;
        const legacyRange = event.endedAt == null && display.kind === "observation" && display.recordingIncomplete
          ? recordingIncompleteEventRange(event) : null;
        const startedAt = legacyRange ? new Date(legacyRange.start).toISOString() : occurredAt;
        const endedAt = legacyRange ? occurredAt : event.endedAt;
        const summaryTime = formatClock(occurredAt, locale);
        const startTime = legacyRange ? `${timelineDateLabel(startedAt, now, locale)} ${formatClock(startedAt, locale)}` : summaryTime;
        const isInterval = endedAt != null || display.kind === "sleep" || maps.feeding.get(event.id)?.method === "BREAST";
        let endTime: string = t.inProgress;
        if (endedAt != null) {
          endTime = t.timeUnavailable;
          if (Date.parse(endedAt) >= Date.parse(startedAt)) {
            const endDate = localDateKey(endedAt) === localDateKey(startedAt) ? "" : `${timelineDateLabel(endedAt, now, locale)} `;
            endTime = `${endDate}${formatClock(endedAt, locale)}`;
          }
        }
        return (
          <article className={`record-row record-${display.kind}`} data-diaper={display.diaperTone} key={event.id}>
            <button className="record-summary" aria-expanded={isExpanded} onClick={() => setExpandedRecord(isExpanded ? null : event.id)}><span className="record-mark">{display.kind === "breast" ? <ClockIcon /> : display.kind === "bottle" ? <BottleIcon /> : display.kind === "diaper" ? <DiaperIcon /> : display.kind === "sleep" ? <MoonIcon /> : display.extraKind ? <ExtraRecordIcon kind={display.extraKind} /> : <PlusIcon />}</span><time dateTime={occurredAt}>{summaryTime}</time><span className="record-copy"><strong>{display.title}{napNumbers?.get(event.id)}</strong><small>{display.detail}</small></span><ChevronIcon className={isExpanded ? "turned" : ""} /></button>
            <div className="record-expansion" data-open={isExpanded} inert={!isExpanded}>
              <div>
                <dl>
                  <div><dt>{isInterval ? t.startedAt : t.occurredAt}</dt><dd>{startTime}</dd></div>
                  {isInterval && <div><dt>{t.endedAt}</dt><dd>{endTime}</dd></div>}
                  <div><dt>{t.recordedBy}</dt><dd>{familyRecorderLabel(event.createdBy, familyRecorders, locale, localOnly)}</dd></div>
                  {event.eventType === "SOLID_FOOD" && event.note && <div className="solid-food-note">
                    <dt>{locale === "ko" ? "메모" : "メモ"}</dt><dd>{event.note}</dd>
                  </div>}
                </dl>
                {detailed && <button className="text-action" onClick={() => onEdit(event.id)}>{t.edit}</button>}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
