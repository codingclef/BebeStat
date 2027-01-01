import { describe, expect, it } from "vitest";
import type { Baby, CareEvent, CareSnapshot } from "./domain";
import { createAnalysisVisualization, createWeightScale, getInvalidWeightRecords, getWeightRecords, weeklyPointLayout } from "./analysis-visualization";
import { completedSleepKind } from "./sleep-kind";

const baby: Baby = {
  id: "baby",
  scopeId: "scope",
  displayName: "태하",
  birthDate: "2026-08-20",
  birthTime: null,
  birthTimezone: "Asia/Tokyo",
  version: 1,
  createdAt: "2026-08-20T00:00:00.000Z",
  updatedAt: "2026-08-20T00:00:00.000Z",
  archivedAt: null,
};

const empty: CareSnapshot = {
  babies: [baby],
  activeBabyId: baby.id,
  activeTimers: [],
  events: [],
  feedingDetails: [],
  feedingSegments: [],
  diaperDetails: [],
  measurementDetails: [],
  healthObservationItems: [],
  syncState: null,
  pendingCount: 0,
  blockedCount: 0,
  conflictCount: 0,
};

function event(id: string, eventType: CareEvent["eventType"], occurredAt: string, endedAt: string | null = null): CareEvent {
  return { id, scopeId: "scope", babyId: baby.id, eventType, occurredAt, endedAt, note: null, version: 1, createdAt: occurredAt, updatedAt: endedAt ?? occurredAt, deletedAt: null };
}

describe("analysis visualization", () => {
  it("uses seven completed Tokyo days for a past week without clipping attributed sleep at either edge", () => {
    const at = (s: string) => `2026-12-${s}:00+09:00`;
    const snapshot = { ...empty, events: [
      event("night", "SLEEP", at("18T21:00"), at("19T06:00")),
      event("before", "FEEDING", at("18T23:00")),
      event("first", "FEEDING", at("19T01:00")),
      event("second", "FEEDING", at("19T04:00")),
      event("last", "SLEEP", at("25T20:00"), at("26T07:00")),
      { ...event("nap", "SLEEP", at("25T12:00"), at("25T13:00")), sleepKind: "NAP" as const },
      event("outside", "FEEDING", at("26T00:00")),
    ] };
    const now = Date.parse("2027-01-01T00:30:00+09:00");
    const week = createAnalysisVisualization(snapshot, baby, "SEVEN_DAYS", now, 1);
    expect(week.from).toBe(Date.parse(at("19T00:00")));
    expect(week.to).toBe(Date.parse(at("26T00:00")));
    expect(week.days).toHaveLength(7);
    expect(week.days.every((day) => !day.isToday && day.usableForComparison)).toBe(true);
    expect(week.days[0].feedings[0].gap?.seconds).toBe(7200);
    expect(week.metrics.feedingCount).toBe(2);
    expect(week.days[6].sleepBands.at(-1)?.end).toBe(week.to);
    expect(week.days[6].sleep?.seconds).toBe(3600);
    expect(week.weeklyAverages?.sleep).toEqual({ count: 2, seconds: 5 * 3600 });
    expect(week.weeklyAverages?.feeding).toEqual({ count: 1, seconds: 3 * 3600 });
    const recent = createAnalysisVisualization(snapshot, baby, "SEVEN_DAYS", now);
    expect(recent.from).toBe(week.to);
    expect(recent.days[0].sleep?.nightSeconds).toBe(11 * 3600);
    expect(recent.days.at(-1)?.isToday).toBe(true);
  });

  it("uses the corrected clock across midnight and never moves the other ranges", () => {
    const now = Date.parse("2026-08-29T23:59:00+09:00");
    const snapshot = { ...empty, syncState: { serverClockOffsetMs: 120_000 } as CareSnapshot["syncState"] };
    const past = createAnalysisVisualization(snapshot, baby, "SEVEN_DAYS", now, 1);
    expect(past.days.map((day) => day.key)).toEqual([17, 18, 19, 20, 21, 22, 23].map((day) => `2026-08-${day}`));
    expect(past.weeklyAverages?.sleep).toBeNull();
    for (const range of ["TODAY", "LAST_24_HOURS"] as const) {
      expect(createAnalysisVisualization(snapshot, baby, range, now, 1)).toEqual(createAnalysisVisualization(snapshot, baby, range, now));
    }
  });

  it("keeps solid-food counts separate from milk and fits four kinds of marks in a date column", () => {
    const at = (clock: string) => `2026-08-29T${clock}:00+09:00`;
    const food = (id: string, clock: string): CareEvent => ({
      ...event(id, "SOLID_FOOD", at(clock)), note: "두 숟가락", extra: { kind: "SOLID_FOOD", name: "쌀미음" },
    });
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("milk", "FEEDING", at("00:00")), food("near", "00:12"), food("separate", "02:00"),
        food("future", "13:00"), { ...food("deleted", "02:00"), deletedAt: at("03:00") },
        { ...food("other", "07:00"), babyId: "other" }, event("mixed", "DIAPER", at("00:00")),
        { ...event("pill", "SUPPLEMENT", at("00:00")), extra: { kind: "SUPPLEMENT", name: "비타민" } }],
      diaperDetails: [{ eventId: "mixed", hasUrine: true, hasStool: true, urineAmount: null,
        stoolAmount: null, stoolColor: null, stoolConsistency: null }],
    };
    const now = Date.parse(at("12:00"));
    const week = createAnalysisVisualization(snapshot, baby, "SEVEN_DAYS", now);
    const day = week.days.at(-1)!;
    expect(day.solidFoodMarks.map(({ eventId, note }) => [eventId, note])).toEqual([["near", "두 숟가락"], ["separate", "두 숟가락"]]);
    expect(week.metrics.feedingCount).toBe(1);
    expect(week.weeklyAverages?.feeding).toBeNull();
    expect(day.urineMarks.map(({ eventId }) => eventId)).toEqual(["mixed"]);
    expect(day.stoolMarks.map(({ eventId }) => eventId)).toEqual(["mixed"]);
    const { lanes } = weeklyPointLayout(day);
    expect(Object.fromEntries([...lanes].map(([key, lane]) => [key, lane.percent]))).toEqual({
      "urine:mixed": 12.5, "stool:mixed": 37.5, "food:near": 62.5, "pill:pill": 87.5,
    });
    for (const range of ["TODAY", "LAST_24_HOURS"] as const) {
      expect(createAnalysisVisualization(snapshot, baby, range, now).solidFoodMarks).toEqual(day.solidFoodMarks);
    }
  });

  it("keeps the today axis at a full Tokyo day while limiting metrics to now", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("past", "FEEDING", "2026-08-28T16:00:00.000Z"), event("future", "FEEDING", "2026-08-29T04:00:00.000Z")],
      feedingDetails: [
        { eventId: "past", method: "BOTTLE", milkType: "FORMULA", consumedMl: 50, offeredMl: null, amountKnown: true, durationSeconds: null },
        { eventId: "future", method: "BOTTLE", milkType: "FORMULA", consumedMl: 50, offeredMl: null, amountKnown: true, durationSeconds: null },
      ],
    };
    const result = createAnalysisVisualization(snapshot, baby, "TODAY", now);
    expect(new Date(result.axisFrom).toISOString()).toBe("2026-08-28T15:00:00.000Z");
    expect(result.axisTo - result.axisFrom).toBe(86_400_000);
    expect(result.metrics.feedingCount).toBe(1);
    expect(result.feedingMarks.map((mark) => mark.eventId)).toEqual(["past"]);
    expect(result.feedingMarks[0]).toMatchObject({ method: "BOTTLE", milkType: "FORMULA" });
  });

  it("clips a sleep interval that crosses the selected boundary", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("sleep", "SLEEP", "2026-08-28T14:30:00.000Z", "2026-08-28T16:30:00.000Z")],
    };
    const result = createAnalysisVisualization(snapshot, baby, "TODAY", now);
    expect(result.sleepBands).toEqual([{
      eventId: "sleep", start: Date.parse("2026-08-28T15:00:00.000Z"), end: Date.parse("2026-08-28T16:30:00.000Z"), ongoing: false, kind: "NIGHT",
      originalStart: Date.parse("2026-08-28T14:30:00.000Z"), originalEnd: Date.parse("2026-08-28T16:30:00.000Z"), hasOverlap: false, duplicateIndex: null,
    }]);
    expect(result.metrics.sleepSeconds).toBe(5_400);
  });

  it.each(["TODAY", "LAST_24_HOURS"] as const)("distinguishes overlapping, identical and touching sleep records in %s", (range) => {
    const now = Date.parse("2026-08-29T12:01:00+09:00");
    const at = (clock: string) => `2026-08-29T${clock}:00+09:00`;
    const snapshot = { ...empty, events: [
      event("outer", "SLEEP", at("00:00"), at("07:30")),
      event("nested-b", "SLEEP", at("05:00"), at("05:02")),
      event("nested-a", "SLEEP", at("05:00"), at("05:02")),
      event("same-displayed-second", "SLEEP", "2026-08-29T05:00:00.500+09:00", "2026-08-29T05:02:00.800+09:00"),
      event("inside", "SLEEP", at("06:00"), at("07:00")),
      event("touching", "SLEEP", at("07:30"), at("09:00")),
      event("short", "SLEEP", at("09:01"), at("09:02")),
      event("finished", "SLEEP", at("11:58"), at("12:01")),
      event("ongoing", "SLEEP", at("11:58")),
    ] };
    const { sleepBands } = createAnalysisVisualization(snapshot, baby, range, now);
    expect(sleepBands.map(({ eventId, hasOverlap, duplicateIndex }) => [eventId, hasOverlap, duplicateIndex])).toEqual([
      ["outer", true, null], ["nested-a", true, 1], ["nested-b", true, 2], ["same-displayed-second", true, 3], ["inside", true, null],
      ["touching", false, null], ["short", false, null], ["finished", true, null], ["ongoing", true, null],
    ]);
    expect(sleepBands.at(-1)).toMatchObject({ end: now, originalEnd: null, ongoing: true });
  });

  it("builds seven Tokyo calendar buckets and keeps today in progress", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const result = createAnalysisVisualization(empty, baby, "SEVEN_DAYS", now);
    expect(result.days).toHaveLength(7);
    expect(result.days.at(-1)?.isToday).toBe(true);
    expect(result.days.at(-1)?.end).toBe(now);
    expect(result.days.at(-1)?.usableForComparison).toBe(false);
    expect(result.days.every((day, index) => index === 0 || day.start - result.days[index - 1].start === 86_400_000)).toBe(true);
  });

  it("does not dim the current day when the app was first used today", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const newBaby = { ...baby, createdAt: "2026-08-29T02:00:00.000Z" };
    const result = createAnalysisVisualization({ ...empty, babies: [newBaby] }, newBaby, "SEVEN_DAYS", now);
    expect(result.days.at(-1)).toMatchObject({ isToday: true, isPreApp: false, isAppStartDay: false });
    expect(result.days.at(-1)?.usableForComparison).toBe(false);
  });

  const weekNow = Date.parse("2026-08-29T12:00:00+09:00");

  it("groups stool marks by Tokyo date and keeps only visible records for the selected baby", () => {
    const events = [
      event("too-early", "DIAPER", "2026-08-22T23:59:59+09:00"),
      event("week-start", "DIAPER", "2026-08-23T00:00:00+09:00"),
      event("before-midnight", "DIAPER", "2026-08-28T23:59:59+09:00"),
      event("b", "DIAPER", "2026-08-29T00:00:00+09:00"),
      event("a", "DIAPER", "2026-08-29T00:00:00+09:00"),
      event("urine", "DIAPER", "2026-08-29T08:00:00+09:00"),
      event("missing-detail", "DIAPER", "2026-08-29T09:00:00+09:00"),
      { ...event("other-baby", "DIAPER", "2026-08-29T09:00:00+09:00"), babyId: "other" },
      { ...event("deleted", "DIAPER", "2026-08-29T09:00:00+09:00"), deletedAt: "2026-08-29T09:01:00+09:00" },
      event("now", "DIAPER", "2026-08-29T12:00:00+09:00"),
      event("future", "DIAPER", "2026-08-29T13:00:00+09:00"),
    ];
    const diaperDetails = events.filter(({ id }) => id !== "missing-detail").map(({ id }) => ({
      eventId: id, hasStool: id !== "urine", hasUrine: id === "urine" || id === "a",
      stoolAmount: null, stoolColor: null, stoolConsistency: null, urineAmount: null,
    }));
    const result = createAnalysisVisualization({ ...empty, events, diaperDetails }, baby, "SEVEN_DAYS", weekNow);

    expect(result.days.map((day) => day.stoolMarks.map(({ eventId }) => eventId)))
      .toEqual([["week-start"], [], [], [], [], ["before-midnight"], ["a", "b"]]);
    expect(result.days.at(-1)?.stoolMarks[0]).toEqual({
      eventId: "a", at: Date.parse("2026-08-29T00:00:00+09:00"), hasStool: true, hasUrine: true,
    });
    expect(result.diaperMarks.map(({ eventId }) => eventId)).toContain("urine");
  });

  it("credits whole nights to their end date and naps to their start date while keeping the graph split", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      event("night", "SLEEP", "2026-08-28T19:30:00+09:00", "2026-08-29T06:30:00+09:00"),
      { ...event("duplicate", "SLEEP", "2026-08-29T01:00:00+09:00", "2026-08-29T05:00:00+09:00"), sleepKind: "NIGHT" },
      { ...event("nap", "SLEEP", "2026-08-28T12:00:00+09:00", "2026-08-28T14:00:00+09:00"), sleepKind: "NAP" },
      event("unclassified", "SLEEP", "2026-08-29T08:00:00+09:00", "2026-08-29T09:00:00+09:00"),
      { ...event("future-end", "SLEEP", "2026-08-29T11:00:00+09:00", "2026-08-29T12:02:00+09:00"), sleepKind: "NAP" },
    ] }, baby, "SEVEN_DAYS", weekNow);

    expect(result.days.at(-2)?.sleep).toMatchObject({ seconds: 7200, napSeconds: 7200, nightSeconds: 0, hasConflict: false });
    expect(result.days.at(-2)?.metrics.sleepSeconds).toBe(23400);
    expect(result.days.at(-1)?.sleep).toMatchObject({ seconds: 43200, napSeconds: 3600, nightSeconds: 39600, hasConflict: false });
    expect(result.days.at(-1)?.sleep?.records.map(({ eventId }) => eventId)).toEqual(["night", "duplicate", "unclassified"]);
    expect(result.days.at(-1)?.metrics.sleepSeconds).toBe(30600);
    expect(result.weeklyAverages?.classifiedSleep).toEqual({ napSeconds: 7200, nightSeconds: 0, napCount: 1, count: 1 });
  });

  it("counts each eligible merged nap once and includes a night-only day in the daily average", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      event("nap", "SLEEP", "2026-08-26T09:00:00+09:00", "2026-08-26T10:00:00+09:00"),
      event("overlap", "SLEEP", "2026-08-26T09:40:00+09:00", "2026-08-26T11:00:00+09:00"),
      event("touching", "SLEEP", "2026-08-26T11:00:00+09:00", "2026-08-26T11:30:00+09:00"),
      event("zero", "SLEEP", "2026-08-26T16:00:00+09:00", "2026-08-26T16:00:00+09:00"),
      event("night", "SLEEP", "2026-08-27T20:00:00+09:00", "2026-08-28T06:00:00+09:00"),
      event("today", "SLEEP", "2026-08-29T09:00:00+09:00", "2026-08-29T10:00:00+09:00"),
    ] }, baby, "SEVEN_DAYS", weekNow);

    expect(result.weeklyAverages?.classifiedSleep).toEqual({ napSeconds: 4500, nightSeconds: 18_000, napCount: 2, count: 2 });
  });

  it("keeps raw conflicts visible and excludes sleep that intersects a missing prior evening from averages", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      { ...event("conflict-a", "SLEEP", "2026-08-24T12:00:00+09:00", "2026-08-24T14:30:00+09:00"), sleepKind: "NAP" },
      { ...event("conflict-b", "SLEEP", "2026-08-24T14:00:00+09:00", "2026-08-24T15:00:00+09:00"), sleepKind: "NIGHT" },
      { ...event("crossing", "SLEEP", "2026-08-26T20:00:00+09:00", "2026-08-27T07:00:00+09:00"), sleepKind: "NIGHT" },
      event("gap", "OBSERVATION", "2026-08-26T18:00:00+09:00", "2026-08-26T23:00:00+09:00"),
    ], healthObservationItems: [{ id: "missing", eventId: "gap", code: "RECORDING_INCOMPLETE", value: "PRESENT" }] }, baby, "SEVEN_DAYS", weekNow);

    expect(result.days[1].sleep).toMatchObject({ seconds: 10800, hasConflict: true, nightSeconds: 0, napSeconds: 0 });
    expect(result.days[4].sleep).toMatchObject({ seconds: 39600, nightSeconds: 39600, hasIncomplete: true });
    expect(result.weeklyAverages?.sleep).toEqual({ count: 1, seconds: 10800 });
    expect(result.weeklyAverages?.classifiedSleep).toBeNull();
  });

  it("retains overlapping originals on their own dates even when the combined total belongs outside the week", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      { ...event("manual", "SLEEP", "2026-08-22T23:00:00+09:00", "2026-08-23T03:00:00+09:00"), sleepKind: "NAP" },
      event("auto", "SLEEP", "2026-08-23T01:00:00+09:00", "2026-08-23T02:00:00+09:00"),
    ] }, baby, "SEVEN_DAYS", weekNow);

    expect(result.days[0].sleep).toMatchObject({ seconds: 0, hasOverlap: true, hasConflict: false, records: [{ eventId: "auto", kind: "NAP" }] });
    expect(result.weeklyAverages?.sleep).toBeNull();
  });

  it("accounts for an overlapping record that ends before the displayed week when classifying a visible night", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      event("outside", "SLEEP", "2026-08-22T21:00:00+09:00", "2026-08-22T22:30:00+09:00"),
      event("visible", "SLEEP", "2026-08-22T22:00:00+09:00", "2026-08-23T02:00:00+09:00"),
    ] }, baby, "SEVEN_DAYS", weekNow);

    expect(result.days[0].sleepBands.map(({ eventId }) => eventId)).toEqual(["visible"]);
    expect(result.days[0].sleep).toMatchObject({ seconds: 0, hasConflict: true, records: [{ eventId: "visible", kind: "NIGHT" }] });
    expect(result.weeklyAverages?.classifiedSleep).toBeNull();
  });

  it("shows completed manual and ongoing sleep at midnight even before the chart has a new day band", () => {
    const now = Date.parse("2026-08-29T00:00:00+09:00");
    const result = createAnalysisVisualization({ ...empty, events: [
      { ...event("manual", "SLEEP", "2026-08-28T20:00:00+09:00", "2026-08-29T00:00:00+09:00"), sleepKind: "NIGHT" },
      event("ongoing", "SLEEP", "2026-08-28T23:40:00+09:00"),
    ] }, baby, "SEVEN_DAYS", now);

    const today = result.days.at(-1);
    expect(today?.sleepBands).toEqual([]);
    expect(today?.sleep).toMatchObject({ seconds: 14400, records: [
      { eventId: "manual", kind: "NIGHT", end: now },
      { eventId: "ongoing", kind: null, start: now - 20 * 60_000, end: now, ongoing: true },
    ] });
  });

  it("only classifies automatic sleep as a night when it spans both sides of Tokyo midnight", () => {
    const kind = (start: string, end: string | null, sleepKind: CareEvent["sleepKind"] = null) =>
      completedSleepKind({ occurredAt: start, endedAt: end, sleepKind });
    const beforeMidnight = "2026-08-28T14:30:00Z";
    const midnight = "2026-08-28T15:00:00Z";
    const afterMidnight = "2026-08-28T15:30:00Z";
    expect(kind(beforeMidnight, midnight)).toBe("NAP");
    expect(kind(midnight, afterMidnight)).toBe("NAP");
    expect(kind(beforeMidnight, afterMidnight)).toBe("NIGHT");
    expect(kind(beforeMidnight, afterMidnight, "NAP")).toBe("NAP");
    expect(kind(midnight, afterMidnight, "NIGHT")).toBe("NIGHT");
    expect(kind(beforeMidnight, null, "NIGHT")).toBeNull();
  });

  it("lists zero-duration sleep without counting it or splitting awake gaps", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      event("first", "SLEEP", "2026-08-28T10:00:00+09:00", "2026-08-28T11:00:00+09:00"),
      { ...event("zero-manual", "SLEEP", "2026-08-28T10:30:00+09:00", "2026-08-28T10:30:00+09:00"), sleepKind: "NIGHT" },
      event("zero-auto", "SLEEP", "2026-08-28T12:00:00+09:00", "2026-08-28T12:00:00+09:00"),
      event("next", "SLEEP", "2026-08-28T13:00:00+09:00", "2026-08-28T14:00:00+09:00"),
    ] }, baby, "SEVEN_DAYS", weekNow);

    const yesterday = result.days.at(-2);
    expect(yesterday?.sleep).toMatchObject({ seconds: 7200, hasConflict: false });
    expect(yesterday?.sleep?.records.map(({ eventId, kind }) => [eventId, kind])).toEqual([
      ["first", "NAP"], ["zero-manual", "NIGHT"], ["zero-auto", "NAP"], ["next", "NAP"],
    ]);
    expect(yesterday?.sleepBands.map(({ eventId }) => eventId)).toEqual(["first", "next"]);
    expect(result.weeklyAverages?.awake).toEqual({ count: 1, seconds: 7200 });
  });

  it("uses the aligned clock for a synced sleep that finishes after Tokyo midnight", () => {
    const deviceNow = Date.parse("2026-08-28T23:59:00+09:00");
    const result = createAnalysisVisualization({ ...empty,
      events: [event("synced", "SLEEP", "2026-08-28T23:20:00+09:00", "2026-08-29T00:01:00+09:00")],
      syncState: { scopeId: baby.scopeId, status: "IDLE", lastPulledUpdatedAt: null, lastPulledId: null,
        lastSuccessfulSyncAt: null, lastAttemptedAt: null, lastError: null, consecutiveFailures: 0,
        nextAutomaticSyncAt: null, serverClockOffsetMs: 120_000 },
    }, baby, "SEVEN_DAYS", deviceNow);

    expect(result.days.at(-1)).toMatchObject({ key: "2026-08-29", sleep: { nightSeconds: 2460, records: [{ kind: "NIGHT", eventId: "synced" }] } });
  });

  it("counts overlapping and touching sleep once and retains actual sleep-gap endpoints", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      event("prior", "SLEEP", "2026-08-22T23:00:00+09:00", "2026-08-23T00:00:00+09:00"),
      event("first", "SLEEP", "2026-08-23T03:00:00+09:00", "2026-08-23T05:00:00+09:00"),
      event("overlap", "SLEEP", "2026-08-23T04:00:00+09:00", "2026-08-23T06:00:00+09:00"),
      event("touching", "SLEEP", "2026-08-23T06:00:00+09:00", "2026-08-23T06:30:00+09:00"),
      event("before-midnight", "SLEEP", "2026-08-23T21:00:00+09:00", "2026-08-23T22:00:00+09:00"),
      event("overnight", "SLEEP", "2026-08-24T01:00:00+09:00", "2026-08-25T06:00:00+09:00"),
    ] }, baby, "SEVEN_DAYS", weekNow);

    expect(result.days.slice(0, 3).map((day) => day.metrics.sleepSeconds)).toEqual([16_200, 82_800, 21_600]);
    expect(result.days[0].sleepBands.map((band) => band.eventId)).toEqual(["first", "overlap", "touching", "before-midnight"]);
    expect(result.days[1].sleepBands[0].eventId).toBe(result.days[2].sleepBands[0].eventId);
    expect(result.metrics.sleepSeconds).toBe(120_600);
    expect(result.weeklyAverages).toMatchObject({ sleep: { count: 2, seconds: 60_300 }, awake: { count: 3, seconds: 24_600 } });
  });

  it("uses the start of an ongoing sleep and does not invent an end or a gap over an empty date", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      event("before-empty", "SLEEP", "2026-08-24T23:00:00+09:00", "2026-08-25T00:00:00+09:00"),
      event("after-empty", "SLEEP", "2026-08-26T01:00:00+09:00", "2026-08-26T10:00:00+09:00"),
      event("ongoing", "SLEEP", "2026-08-26T12:00:00+09:00"),
      event("during", "SLEEP", "2026-08-26T13:00:00+09:00", "2026-08-26T14:00:00+09:00"),
      event("also-during", "SLEEP", "2026-08-26T16:00:00+09:00", "2026-08-26T17:00:00+09:00"),
    ] }, baby, "SEVEN_DAYS", weekNow);

    expect(result.weeklyAverages).toMatchObject({ sleep: { count: 2, seconds: 21_600 }, awake: { count: 1, seconds: 7200 } });
    expect(result.days.at(-1)?.sleepBands).toMatchObject([{ eventId: "ongoing", end: weekNow, ongoing: true }]);
  });

  it("keeps recorded feeding starts and filters weekly samples at missing, empty and calendar boundaries", () => {
    const result = createAnalysisVisualization({ ...empty,
      events: [
        event("prior", "FEEDING", "2026-08-22T23:40:00+09:00"),
        event("first", "FEEDING", "2026-08-23T02:10:00+09:00"),
        event("bottle", "FEEDING", "2026-08-23T05:10:00+09:00"),
        event("tie", "FEEDING", "2026-08-23T05:10:00+09:00"),
        event("valid-midnight", "FEEDING", "2026-08-24T01:10:00+09:00"),
        event("missing", "OBSERVATION", "2026-08-24T08:00:00+09:00", "2026-08-25T08:00:00+09:00"),
        event("during-missing", "FEEDING", "2026-08-25T07:00:00+09:00"),
        event("after-missing", "FEEDING", "2026-08-25T09:00:00+09:00"),
        event("after-empty", "FEEDING", "2026-08-27T07:00:00+09:00"),
        { ...event("other", "FEEDING", "2026-08-28T08:00:00+09:00"), babyId: "other" },
        { ...event("deleted", "FEEDING", "2026-08-28T23:00:00+09:00"), deletedAt: new Date(weekNow).toISOString() },
        event("active", "FEEDING", "2026-08-29T02:10:00+09:00"),
      ],
      feedingDetails: [{ eventId: "active", method: "BREAST", milkType: null, consumedMl: null, offeredMl: null, amountKnown: false, durationSeconds: null }],
      healthObservationItems: [{ id: "marker", eventId: "missing", code: "RECORDING_INCOMPLETE", value: "PRESENT" }],
    }, baby, "SEVEN_DAYS", weekNow);

    expect(result.days[0].feedings.map(({ eventId, gap }) => [eventId, gap?.seconds])).toEqual([["first", 9000], ["bottle", 10800], ["tie", 0]]);
    expect(result.days[1].incompleteRanges[0].start).toBe(Date.parse("2026-08-24T08:00:00+09:00"));
    expect(result.days[2].incompleteRanges[0].end).toBe(Date.parse("2026-08-25T08:00:00+09:00"));
    expect(result.days[2].feedings[1].gap?.issue).toBe("incomplete");
    expect(result.days[4].feedings[0].gap?.issue).toBe("empty-day");
    expect(result.days.at(-1)?.feedings).toMatchObject([{ eventId: "active", ongoing: true }]);
    expect(result.weeklyAverages).toEqual({ sleep: null, awake: null, feeding: { count: 1, seconds: 10_800 }, classifiedSleep: null });
  });

  it("weights each usable feeding gap once and excludes today's closed interval", () => {
    const result = createAnalysisVisualization({ ...empty, events: [
      event("first", "FEEDING", "2026-08-27T19:00:00+09:00"),
      event("second", "FEEDING", "2026-08-27T23:00:00+09:00"),
      event("third", "FEEDING", "2026-08-28T02:00:00+09:00"),
      event("fourth", "FEEDING", "2026-08-28T04:00:00+09:00"),
      event("today", "FEEDING", "2026-08-29T02:00:00+09:00"),
    ] }, baby, "SEVEN_DAYS", weekNow);
    expect(result.weeklyAverages?.feeding).toEqual({ count: 3, seconds: 10_800 });
  });
});

describe("weight visualization", () => {
  it("keeps valid past weight records ordered and ignores deleted or future rows", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const deleted = { ...event("deleted", "MEASUREMENT", "2026-08-27T03:00:00.000Z"), deletedAt: "2026-08-28T00:00:00.000Z" };
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("new", "MEASUREMENT", "2026-08-28T03:00:00.000Z"), event("old", "MEASUREMENT", "2026-08-26T03:00:00.000Z"), deleted, event("future", "MEASUREMENT", "2026-08-30T03:00:00.000Z")],
      measurementDetails: [
        { eventId: "new", kind: "WEIGHT", value: 3_600, unit: "G", measuredAtFacility: true },
        { eventId: "old", kind: "WEIGHT", value: 3_300, unit: "G", measuredAtFacility: false },
        { eventId: "deleted", kind: "WEIGHT", value: 3_400, unit: "G", measuredAtFacility: false },
        { eventId: "future", kind: "WEIGHT", value: 3_700, unit: "G", measuredAtFacility: false },
      ],
    };
    expect(getWeightRecords(snapshot, baby.id, now).map((record) => record.eventId)).toEqual(["old", "new"]);
  });

  it("uses at least a 500g vertical span for small changes", () => {
    const scale = createWeightScale([
      { eventId: "a", occurredAt: "2026-08-20T00:00:00.000Z", timestamp: 1, valueG: 3_300, measuredAtFacility: false, note: null },
      { eventId: "b", occurredAt: "2026-08-21T00:00:00.000Z", timestamp: 2, valueG: 3_360, measuredAtFacility: false, note: null },
    ]);
    expect(scale).not.toBeNull();
    expect(scale!.max - scale!.min).toBeGreaterThanOrEqual(500);
    expect(scale!.ticks).toContain(3_300);
  });

  it("keeps an out-of-range local weight out of the chart and exposes it for repair", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("valid", "MEASUREMENT", "2026-08-28T01:00:00.000Z"), event("invalid", "MEASUREMENT", "2026-08-28T02:00:00.000Z")],
      measurementDetails: [
        { eventId: "valid", kind: "WEIGHT", value: 3_300, unit: "G", measuredAtFacility: false },
        { eventId: "invalid", kind: "WEIGHT", value: 30_230_000, unit: "G", measuredAtFacility: true },
      ],
    };
    expect(getWeightRecords(snapshot, baby.id, now).map((record) => record.eventId)).toEqual(["valid"]);
    expect(getInvalidWeightRecords(snapshot, baby.id, now).map((record) => record.eventId)).toEqual(["invalid"]);
  });

  it("always bounds the number of vertical ticks even for a corrupt span", () => {
    const scale = createWeightScale([
      { eventId: "a", occurredAt: "2026-08-20T00:00:00.000Z", timestamp: 1, valueG: 3_300, measuredAtFacility: false, note: null },
      { eventId: "b", occurredAt: "2026-08-21T00:00:00.000Z", timestamp: 2, valueG: 30_230_000, measuredAtFacility: false, note: null },
    ]);
    expect(scale).not.toBeNull();
    expect(scale!.ticks.length).toBeLessThanOrEqual(8);
  });
});
