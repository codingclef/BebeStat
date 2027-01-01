import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CareRepository, needsWeekHistory } from "./care-repository";
import { createAnalysisVisualization } from "./analysis-visualization";
import { BebeStatDatabase } from "./local-db";

let db: BebeStatDatabase;
let repository: CareRepository;

beforeEach(() => {
  // Fixtures use fixed dates, so shift "now" next to them to keep them inside the snapshot history window.
  // Shifting the real clock keeps millisecond resolution, which record ordering depends on.
  const realNow = Date.now.bind(Date);
  const offset = Date.parse("2026-09-01T00:00:00.000Z") - realNow();
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
  db = new BebeStatDatabase(`haruwa-test-${crypto.randomUUID()}`);
  repository = new CareRepository(db);
});

afterEach(async () => {
  db.close();
  await db.delete();
  vi.restoreAllMocks();
});

async function createBaby(name = "하루") {
  return repository.createBaby({ displayName: name, birthDate: "2026-08-20", birthTime: null });
}

describe("CareRepository", () => {
  it("stores the signed-in recorder and expressed milk type on a new bottle record", async () => {
    const signedInRepository = new CareRepository(db, "family", "parent-user-id");
    const baby = await signedInRepository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    const eventId = await signedInRepository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 70, amountKnown: true, milkType: "EXPRESSED_BREAST_MILK" });

    expect(await db.careEvents.get(eventId)).toMatchObject({ createdBy: "parent-user-id", updatedBy: "parent-user-id" });
    expect(await db.feedingDetails.get(eventId)).toMatchObject({ method: "BOTTLE", milkType: "EXPRESSED_BREAST_MILK", consumedMl: 70 });
  });

  it("keeps multiple babies and the most recently selected baby", async () => {
    const first = await createBaby("하루");
    const second = await createBaby("아기 2");
    expect((await repository.snapshot()).activeBabyId).toBe(second.id);

    await repository.setActiveBaby(first.id);
    const snapshot = await repository.snapshot();
    expect(snapshot.babies.map((baby) => baby.displayName)).toEqual(["하루", "아기 2"]);
    expect(snapshot.activeBabyId).toBe(first.id);
  });

  it("archives one baby without deleting its records and selects the remaining baby", async () => {
    const first = await createBaby("태하");
    const second = await createBaby("태하");
    await repository.recordBottle({ babyId: first.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 60, amountKnown: true });
    await db.localMutations.where("entityId").equals(second.id).delete();

    await repository.archiveBaby(second.id);

    const snapshot = await repository.snapshot();
    expect(snapshot.babies.map((baby) => baby.id)).toEqual([first.id]);
    expect(snapshot.activeBabyId).toBe(first.id);
    expect(snapshot.events).toHaveLength(1);
    expect((await db.babies.get(second.id))?.archivedAt).not.toBeNull();
    const babyMutations = await db.localMutations.where("entityId").equals(second.id).sortBy("createdAt");
    expect(babyMutations.at(-1)).toMatchObject({ operation: "DELETE", entityType: "BABY", baseVersion: 1 });
  });

  it("does not archive the last baby or a baby with an active feeding timer", async () => {
    const first = await createBaby("태하");
    await expect(repository.archiveBaby(first.id)).rejects.toThrow("마지막 아이");

    await createBaby("아기 2");
    await repository.startBreastFeeding(first.id, "LEFT", "2026-08-25T00:00:00.000Z");
    await expect(repository.archiveBaby(first.id)).rejects.toThrow("진행 중인 수유");
  });

  it("does not archive a baby with an active sleep record", async () => {
    const first = await createBaby("태하");
    await createBaby("아기 2");
    await repository.startSleep(first.id, "2026-08-25T00:00:00.000Z");
    await expect(repository.archiveBaby(first.id)).rejects.toThrow("진행 중인 수면");
  });

  it("waits for a newly created baby to sync before archiving", async () => {
    await createBaby("태하");
    const second = await createBaby("아기 2");
    await expect(repository.archiveBaby(second.id)).rejects.toThrow("동기화가 끝난 뒤");
  });

  it("distinguishes zero milliliters from an unknown amount", async () => {
    const baby = await createBaby();
    await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 0, amountKnown: true });
    await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T01:00:00.000Z", consumedMl: null, amountKnown: false });

    const snapshot = await repository.snapshot();
    const details = snapshot.feedingDetails.sort((left, right) => left.eventId.localeCompare(right.eventId));
    expect(details.some((detail) => detail.amountKnown && detail.consumedMl === 0)).toBe(true);
    expect(details.some((detail) => !detail.amountKnown && detail.consumedMl === null)).toBe(true);
  });

  it("stores and edits an optional bottle feeding duration", async () => {
    const baby = await createBaby();
    const eventId = await repository.recordBottle({
      babyId: baby.id,
      occurredAt: "2026-08-25T00:00:00.000Z",
      consumedMl: 70,
      amountKnown: true,
      durationSeconds: 750,
    });
    expect(await db.feedingDetails.get(eventId)).toMatchObject({ durationSeconds: 750 });

    await repository.updateEvent({
      eventId,
      babyId: baby.id,
      occurredAt: "2026-08-25T00:00:00.000Z",
      note: null,
      bottle: { consumedMl: 70, amountKnown: true, milkType: "FORMULA", durationSeconds: 600 },
    });
    expect(await db.feedingDetails.get(eventId)).toMatchObject({ durationSeconds: 600 });
  });

  it("rejects malformed bottle values and timestamps before writing local data", async () => {
    const baby = await createBaby();
    await db.localMutations.clear();

    await expect(repository.recordBottle({ babyId: baby.id, occurredAt: "not-a-date", consumedMl: 60, amountKnown: true })).rejects.toThrow("Event time");
    await expect(repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: Number.NaN, amountKnown: true })).rejects.toThrow("Bottle amounts");
    await expect(repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 60, offeredMl: -1, amountKnown: true })).rejects.toThrow("Bottle amounts");
    await expect(repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 60, amountKnown: false })).rejects.toThrow("Bottle amounts");
    await expect(repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 60, amountKnown: true, durationSeconds: 21_601 })).rejects.toThrow("Bottle feeding duration");

    expect(await db.careEvents.count()).toBe(0);
    expect(await db.localMutations.count()).toBe(0);
  });

  it("keeps the live app snapshot bounded while loading older timeline details on demand", async () => {
    const baby = await createBaby();
    const oldEventId = await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-01-10T00:00:00.000Z", consumedMl: 50, amountKnown: true });
    await repository.recordDiaper({ babyId: baby.id, occurredAt: new Date(Date.now()).toISOString(), hasUrine: true, hasStool: false });

    const liveSnapshot = await repository.snapshot(30);
    expect(liveSnapshot.events.some((event) => event.id === oldEventId)).toBe(false);

    const timeline = await repository.timelineSnapshot(baby.id, Date.parse("2026-01-01T00:00:00.000Z"), "FEEDING");
    expect(timeline.events.map((event) => event.id)).toContain(oldEventId);
    expect(timeline.feedingDetails).toEqual([expect.objectContaining({ eventId: oldEventId, consumedMl: 50 })]);
  });

  it("reads only the requested archive page, its boundaries and the previous feeding without writing", async () => {
    const baby = await createBaby();
    const other = await createBaby("다른 아이");
    const from = Date.parse("2026-01-10T00:00:00+09:00");
    const iso = (hours: number) => new Date(from + hours * 3_600_000).toISOString();
    const bottle = (hours: number) => repository.recordBottle({ babyId: baby.id, occurredAt: iso(hours), consumedMl: 70, amountKnown: true });
    const old = await bottle(-100);
    const previous = await bottle(-60);
    const first = await bottle(0);
    const last = await bottle(167);
    const later = await bottle(200);
    const deleted = await bottle(-45);
    await repository.deleteEvent(deleted);
    await repository.recordDiaper({ babyId: other.id, occurredAt: iso(-400), hasUrine: true, hasStool: false });
    const pending = await db.localMutations.count();
    const page = await repository.weeklySnapshot(baby.id, from, true);
    expect(page.hasOlder).toBe(true);
    expect(page.events.map((event) => event.id).sort()).toEqual([previous, first, last].sort());
    expect(page.feedingDetails).toHaveLength(3);
    expect((await repository.weeklySnapshot(baby.id, from, false)).events).toEqual([]);
    expect((await repository.weeklySnapshot(baby.id, Date.parse(iso(-100)), true)).hasOlder).toBe(false);
    expect((await repository.snapshot()).events.map(({ id }) => id)).not.toContain(old);
    expect(await db.careEvents.get(later)).toBeDefined();
    expect(await db.localMutations.count()).toBe(pending);
  });

  it("excludes the first night when a marker beginning two dates earlier overlaps it", async () => {
    const baby = await createBaby();
    const from = Date.parse("2026-01-10T00:00:00+09:00");
    const iso = (hours: number) => new Date(from + hours * 3_600_000).toISOString();
    await db.babies.update(baby.id, { createdAt: iso(-96) });
    await repository.recordObservation({ babyId: baby.id, occurredAt: iso(-27), endedAt: iso(-3), code: "RECORDING_INCOMPLETE" });
    const night = await repository.startSleep(baby.id, iso(-4));
    await repository.finishSleep(night, iso(6));
    const all = await repository.snapshot(365);
    const page = await repository.weeklySnapshot(baby.id, from, true);
    const now = Date.parse(iso(13 * 24 + 8));
    const week = (snapshot: typeof all) => createAnalysisVisualization(snapshot, all.babies[0], "SEVEN_DAYS", now, 1);
    const archived = week({ ...all, ...page });
    expect(archived.days[0].sleep).toMatchObject({ seconds: 36000, hasIncomplete: true });
    expect(archived.weeklyAverages).toEqual(week(all).weeklyAverages);
    expect(archived.weeklyAverages?.sleep).toBeNull();
    expect(needsWeekHistory(from, Date.parse(iso(118 * 24 + 8)))).toBe(true);
  });

  it("uses chart records and actual marker intervals for the first accessible week", async () => {
    const baby = await createBaby();
    const from = Date.parse("2026-01-09T15:00:00.000Z");
    await repository.recordObservation({ babyId: baby.id, occurredAt: "2026-01-01T00:00:00.000Z", code: "OTHER" });
    await repository.recordDiaper({ babyId: baby.id, occurredAt: "2026-01-09T15:00:00+00:00", hasUrine: true, hasStool: false });
    expect((await repository.weeklySnapshot(baby.id, from, false)).hasOlder).toBe(false);
    await repository.recordObservation({ babyId: baby.id, occurredAt: "2026-01-09T16:00:00.000Z", code: "RECORDING_INCOMPLETE" });
    expect((await repository.weeklySnapshot(baby.id, from, false)).hasOlder).toBe(true);
  });

  it("keeps an old quarantined record available for guided repair", async () => {
    const baby = await createBaby();
    const eventId = await repository.recordDiaper({ babyId: baby.id, occurredAt: "2025-01-10T00:00:00.000Z", hasUrine: true, hasStool: false });
    await db.diaperDetails.update(eventId, { hasUrine: false });
    const mutation = await db.localMutations.where("entityId").equals(eventId).first();
    expect(mutation).toBeDefined();
    await db.localMutations.update(mutation!.id, { lastError: "LOCAL_VALIDATION:DIAPER_SELECTION_REQUIRED" });

    const snapshot = await repository.snapshot(30);
    expect(snapshot.events.map((event) => event.id)).toContain(eventId);
    expect(snapshot.diaperDetails).toEqual([expect.objectContaining({ eventId, hasUrine: false, hasStool: false })]);
    expect(snapshot.blockedCount).toBe(1);
  });

  it("updates one diaper event when urine and stool occur together", async () => {
    const baby = await createBaby();
    const eventId = await repository.recordDiaper({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", hasUrine: true, hasStool: false });
    await repository.addToDiaper(eventId, "stool");

    const snapshot = await repository.snapshot();
    expect(snapshot.events).toHaveLength(1);
    expect(snapshot.diaperDetails[0]).toMatchObject({ hasUrine: true, hasStool: true });
  });

  it("stores timestamped feeding segments across switching and pausing", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "LEFT", "2026-08-25T00:00:00.000Z");
    await repository.switchBreastSide(eventId, "RIGHT", "2026-08-25T00:05:00.000Z");
    await repository.pauseBreastFeeding(eventId, "2026-08-25T00:12:00.000Z");
    await repository.resumeBreastFeeding(eventId, "2026-08-25T00:14:00.000Z");
    await repository.finishBreastFeeding(eventId, "2026-08-25T00:17:00.000Z");

    const snapshot = await repository.snapshot();
    expect(snapshot.activeTimers).toHaveLength(0);
    expect(snapshot.feedingSegments.map((segment) => [segment.side, segment.startedAt, segment.endedAt])).toEqual([
      ["LEFT", "2026-08-25T00:00:00.000Z", "2026-08-25T00:05:00.000Z"],
      ["RIGHT", "2026-08-25T00:05:00.000Z", "2026-08-25T00:12:00.000Z"],
      ["RIGHT", "2026-08-25T00:14:00.000Z", "2026-08-25T00:17:00.000Z"],
    ]);
  });

  it("caps a delayed finish at 30 minutes across both sides, excluding pauses", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "LEFT", "2026-08-25T00:00:00.000Z");
    await repository.switchBreastSide(eventId, "RIGHT", "2026-08-25T00:10:00.000Z");
    await repository.pauseBreastFeeding(eventId, "2026-08-25T00:20:00.000Z");
    await repository.resumeBreastFeeding(eventId, "2026-08-25T00:50:00.000Z");
    await repository.finishBreastFeeding(eventId, "2026-08-25T01:10:00.000Z");

    expect((await repository.snapshot()).activeTimers).toHaveLength(0);
    expect(await db.careEvents.get(eventId)).toMatchObject({ endedAt: "2026-08-25T01:00:00.000Z", updatedAt: "2026-08-25T01:10:00.000Z" });
    expect((await db.feedingSegments.where("eventId").equals(eventId).sortBy("sequence")).map((segment) => [segment.side, segment.startedAt, segment.endedAt])).toEqual([
      ["LEFT", "2026-08-25T00:00:00.000Z", "2026-08-25T00:10:00.000Z"],
      ["RIGHT", "2026-08-25T00:10:00.000Z", "2026-08-25T00:20:00.000Z"],
      ["RIGHT", "2026-08-25T00:50:00.000Z", "2026-08-25T01:00:00.000Z"],
    ]);
  });

  it("handles queued side and pause commands after the limit without retaining excess segments", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "LEFT", "2026-08-25T00:00:00.000Z");
    const actions = [
      repository.switchBreastSide(eventId, "RIGHT", "2026-08-25T00:10:00.000Z"),
      repository.pauseBreastFeeding(eventId, "2026-08-25T00:35:00.000Z"),
      repository.switchBreastSide(eventId, "LEFT", "2026-08-25T00:40:00.000Z"),
      repository.finishBreastFeeding(eventId, "2026-08-25T00:45:00.000Z"),
      repository.resumeBreastFeeding(eventId, "2026-08-25T00:46:00.000Z"),
    ];
    await Promise.all(actions);

    expect((await repository.snapshot()).activeTimers).toHaveLength(0);
    expect(await db.careEvents.get(eventId)).toMatchObject({ endedAt: "2026-08-25T00:30:00.000Z" });
    expect((await db.feedingSegments.where("eventId").equals(eventId).sortBy("sequence")).map((segment) => [segment.side, segment.endedAt])).toEqual([
      ["LEFT", "2026-08-25T00:10:00.000Z"],
      ["RIGHT", "2026-08-25T00:30:00.000Z"],
    ]);
  });

  it("finishes only once when multiple contexts complete the same timer", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "LEFT", "2026-08-25T00:00:00.000Z");
    const otherRepository = new CareRepository(db);
    await Promise.all([
      repository.finishBreastFeeding(eventId, "2026-08-25T00:30:00.000Z"),
      otherRepository.finishBreastFeeding(eventId, "2026-08-25T00:35:00.000Z"),
    ]);
    await repository.finishBreastFeeding(eventId, "2026-08-25T00:40:00.000Z");

    expect(await db.careEvents.get(eventId)).toMatchObject({ endedAt: "2026-08-25T00:30:00.000Z", version: 2 });
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(2);
  });

  it("serializes rapid timer actions and resumes immediately on the opposite side", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "RIGHT", "2026-08-25T00:00:00.000Z");
    const timestampResolvers: Array<(value: string) => void> = [];
    const internalRepository = repository as unknown as { editTimestamp: () => Promise<string> };
    internalRepository.editTimestamp = () => new Promise((resolve) => timestampResolvers.push(resolve));

    const pause = repository.pauseBreastFeeding(eventId);
    const switchSide = repository.switchBreastSide(eventId, "LEFT");
    const redundantResume = repository.resumeBreastFeeding(eventId);

    await vi.waitFor(() => expect(timestampResolvers).toHaveLength(1));
    timestampResolvers[0]("2026-08-25T00:10:00.000Z");
    await vi.waitFor(() => expect(timestampResolvers).toHaveLength(2));
    timestampResolvers[1]("2026-08-25T00:12:00.000Z");
    await vi.waitFor(() => expect(timestampResolvers).toHaveLength(3));
    timestampResolvers[2]("2026-08-25T00:13:00.000Z");
    await Promise.all([pause, switchSide, redundantResume]);

    const snapshot = await repository.snapshot();
    expect(snapshot.activeTimers[0]).toMatchObject({ eventId, activeSide: "LEFT", paused: false });
    expect(snapshot.feedingSegments.map((segment) => [segment.side, segment.startedAt, segment.endedAt])).toEqual([
      ["RIGHT", "2026-08-25T00:00:00.000Z", "2026-08-25T00:10:00.000Z"],
      ["LEFT", "2026-08-25T00:12:00.000Z", null],
    ]);
  });

  it("stays paused when the already selected side is pressed", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "LEFT", "2026-08-25T00:00:00.000Z");
    await repository.pauseBreastFeeding(eventId, "2026-08-25T00:10:00.000Z");
    await repository.switchBreastSide(eventId, "LEFT", "2026-08-25T00:12:00.000Z");

    const snapshot = await repository.snapshot();
    expect(snapshot.activeTimers[0]).toMatchObject({ eventId, activeSide: "LEFT", paused: true });
    expect(snapshot.feedingSegments.map((segment) => [segment.side, segment.startedAt, segment.endedAt])).toEqual([
      ["LEFT", "2026-08-25T00:00:00.000Z", "2026-08-25T00:10:00.000Z"],
    ]);
  });

  it("soft deletes and restores a record without losing its detail", async () => {
    const baby = await createBaby();
    const eventId = await repository.recordDiaper({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", hasUrine: false, hasStool: true, stoolColor: "YELLOW" });
    await repository.deleteEvent(eventId);
    expect((await repository.snapshot()).events).toHaveLength(0);

    await repository.restoreEvent(eventId);
    const snapshot = await repository.snapshot();
    expect(snapshot.events).toHaveLength(1);
    expect(snapshot.diaperDetails[0].stoolColor).toBe("YELLOW");
  });

  it("records and edits v0.2 sleep, measurement, and observation data locally first", async () => {
    const baby = await createBaby();
    await db.localMutations.clear();
    const sleepId = await repository.startSleep(baby.id, "2026-08-25T00:00:00.000Z");
    await repository.finishSleep(sleepId, "2026-08-25T01:00:00.000Z");
    await repository.updateEvent({ eventId: sleepId, babyId: baby.id, occurredAt: "2026-08-24T23:50:00.000Z", endedAt: "2026-08-25T01:10:00.000Z", note: "수정" });
    const weightId = await repository.recordMeasurement({ babyId: baby.id, occurredAt: "2026-08-25T02:00:00.000Z", kind: "WEIGHT", value: 3320, measuredAtFacility: true });
    const observationId = await repository.recordObservation({ babyId: baby.id, occurredAt: "2026-08-25T03:00:00.000Z", code: "RASH", note: "볼" });

    const snapshot = await repository.snapshot();
    expect(snapshot.events.find((event) => event.id === sleepId)).toMatchObject({ occurredAt: "2026-08-24T23:50:00.000Z", endedAt: "2026-08-25T01:10:00.000Z", note: "수정" });
    expect(snapshot.measurementDetails).toEqual([expect.objectContaining({ eventId: weightId, kind: "WEIGHT", value: 3320, unit: "G", measuredAtFacility: true })]);
    expect(snapshot.healthObservationItems).toEqual([expect.objectContaining({ eventId: observationId, code: "RASH", value: "PRESENT" })]);
    expect(await db.localMutations.where("entityId").equals(sleepId).count()).toBe(3);
    expect(await db.localMutations.where("entityId").equals(weightId).count()).toBe(1);
    expect(await db.localMutations.where("entityId").equals(observationId).count()).toBe(1);
  });

  it("updates an open sleep's start and preserves a finish when the edit omits the end", async () => {
    const baby = await createBaby();
    const eventId = await repository.startSleep(baby.id, "2026-08-25T00:00:00.000Z");
    const change = { eventId, babyId: baby.id, occurredAt: "2026-08-24T23:45:00.000Z", note: null };
    await repository.updateEvent(change);
    expect(await db.careEvents.get(eventId)).toMatchObject({ occurredAt: change.occurredAt, endedAt: null });

    const endedAt = "2026-08-25T00:30:00.000Z";
    await repository.finishSleep(eventId, endedAt);
    const laterEdit = { ...change, occurredAt: "2026-08-24T23:40:00.000Z" };
    await repository.updateEvent(laterEdit);
    await expect(repository.updateEvent({ ...laterEdit, endedAt: null })).rejects.toThrow("Completed sleep requires an end time");
    expect(await db.careEvents.get(eventId)).toMatchObject({ occurredAt: laterEdit.occurredAt, endedAt, version: 4 });
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(4);
  });

  it("keeps a recently backdated open sleep finishable outside the snapshot history", async () => {
    const baby = await createBaby();
    const eventId = await repository.startSleep(baby.id);
    const occurredAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await repository.updateEvent({ eventId, babyId: baby.id, occurredAt, note: null });
    const open = (await db.careEvents.get(eventId))!;
    await db.careEvents.bulkPut([
      { ...open, id: crypto.randomUUID(), scopeId: "another-family" },
      { ...open, id: crypto.randomUUID(), deletedAt: open.updatedAt },
      { ...open, id: crypto.randomUUID(), updatedAt: occurredAt },
    ]);
    expect((await repository.snapshot(1)).events.map((event) => event.id)).toEqual([eventId]);

    await repository.finishSleep(eventId);
    expect((await repository.snapshot(1)).events).toEqual([]);
    expect((await repository.timelineSnapshot(baby.id, Date.parse(occurredAt), "SLEEP")).events).toContainEqual(
      expect.objectContaining({ id: eventId, occurredAt, endedAt: expect.any(String) }),
    );
  });

  it("rejects out-of-range measurements before writing local data or mutations", async () => {
    const baby = await createBaby();
    await db.localMutations.clear();

    await expect(repository.recordMeasurement({ babyId: baby.id, occurredAt: "2026-08-25T02:00:00.000Z", kind: "WEIGHT", value: 30_230_000, measuredAtFacility: false })).rejects.toThrow("99,999g");
    await expect(repository.recordMeasurement({ babyId: baby.id, occurredAt: "2026-08-25T02:00:00.000Z", kind: "TEMPERATURE", value: 450, measuredAtFacility: false })).rejects.toThrow("45.0°C");
    expect(await db.measurementDetails.count()).toBe(0);
    expect(await db.localMutations.count()).toBe(0);
  });

  it("rejects an oversized note before writing local data or mutations", async () => {
    const baby = await createBaby();
    await db.localMutations.clear();

    await expect(repository.recordMeasurement({
      babyId: baby.id,
      occurredAt: "2026-08-25T02:00:00.000Z",
      kind: "WEIGHT",
      value: 3_200,
      note: "가".repeat(2_001),
    })).rejects.toThrow("2,000");
    expect(await db.careEvents.count()).toBe(0);
    expect(await db.localMutations.count()).toBe(0);
  });

  it("stores a recording-incomplete period as one observation mutation", async () => {
    const baby = await createBaby();
    await db.localMutations.clear();
    const eventId = await repository.recordObservation({
      babyId: baby.id,
      occurredAt: "2026-08-28T03:00:00.000Z",
      endedAt: "2026-08-29T03:00:00.000Z",
      code: "RECORDING_INCOMPLETE",
    });

    const snapshot = await repository.snapshot();
    expect(snapshot.events[0]).toMatchObject({
      id: eventId,
      occurredAt: "2026-08-28T03:00:00.000Z",
      endedAt: "2026-08-29T03:00:00.000Z",
    });
    expect(snapshot.healthObservationItems[0]).toMatchObject({ eventId, code: "RECORDING_INCOMPLETE" });
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(1);
  });

  it("keeps only one active sleep record per baby", async () => {
    const baby = await createBaby();
    const [first, second] = await Promise.all([
      repository.startSleep(baby.id, "2026-08-25T00:00:00.000Z"),
      repository.startSleep(baby.id, "2026-08-25T00:05:00.000Z"),
    ]);
    expect(second).toBe(first);
    expect((await repository.snapshot()).events.filter((event) => event.eventType === "SLEEP")).toHaveLength(1);
    expect(await db.localMutations.where("entityId").equals(first).count()).toBe(1);
  });

  it("recovers a deleted historical revision as one terminal local edit", async () => {
    const baby = await createBaby();
    const eventId = await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 60, amountKnown: true });
    await repository.deleteEvent(eventId);
    await db.localMutations.clear();

    await repository.updateEvent({
      eventId,
      babyId: baby.id,
      occurredAt: "2026-08-25T00:05:00.000Z",
      note: "복원",
      restoreDeleted: true,
      bottle: { consumedMl: 40, amountKnown: true, milkType: "FORMULA" },
    });

    const snapshot = await repository.snapshot();
    expect(snapshot.events[0]).toMatchObject({ id: eventId, deletedAt: null, note: "복원" });
    expect(snapshot.feedingDetails[0]).toMatchObject({ consumedMl: 40, amountKnown: true });
    expect(await db.localMutations.toArray()).toHaveLength(1);
    expect((await db.localMutations.toArray())[0]).toMatchObject({ entityId: eventId, operation: "RESTORE", entityType: "CARE_EVENT" });
  });

  it("shifts breast feeding segments when the occurrence time is corrected", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "LEFT", "2026-08-25T00:00:00.000Z");
    await repository.finishBreastFeeding(eventId, "2026-08-25T00:05:00.000Z");
    await repository.updateEvent({ eventId, babyId: baby.id, occurredAt: "2026-08-25T01:00:00.000Z", note: null });

    const snapshot = await repository.snapshot();
    expect(snapshot.events[0].endedAt).toBe("2026-08-25T01:05:00.000Z");
    expect(snapshot.feedingSegments[0]).toMatchObject({ startedAt: "2026-08-25T01:00:00.000Z", endedAt: "2026-08-25T01:05:00.000Z" });
  });

  it("rebuilds editable breast feeding segments from manual durations", async () => {
    const baby = await createBaby();
    const eventId = await repository.startBreastFeeding(baby.id, "RIGHT", "2026-08-25T00:05:00.000Z");
    await repository.switchBreastSide(eventId, "LEFT", "2026-08-25T00:10:00.000Z");
    await repository.pauseBreastFeeding(eventId, "2026-08-25T00:12:00.000Z");
    await repository.resumeBreastFeeding(eventId, "2026-08-25T00:14:00.000Z");
    await repository.finishBreastFeeding(eventId, "2026-08-25T00:16:00.000Z");

    await repository.updateEvent({
      eventId,
      babyId: baby.id,
      occurredAt: "2026-08-25T00:00:00.000Z",
      note: "타이머를 늦게 시작함",
      breast: {
        segments: [
          { side: "RIGHT", durationSeconds: 510 },
          { side: "LEFT", durationSeconds: 120 },
          { side: "LEFT", durationSeconds: 60 },
        ],
      },
    });

    const snapshot = await repository.snapshot();
    expect(snapshot.events[0]).toMatchObject({ occurredAt: "2026-08-25T00:00:00.000Z", endedAt: "2026-08-25T00:13:30.000Z" });
    expect(snapshot.feedingSegments.map((segment) => [segment.side, segment.startedAt, segment.endedAt])).toEqual([
      ["RIGHT", "2026-08-25T00:00:00.000Z", "2026-08-25T00:08:30.000Z"],
      ["LEFT", "2026-08-25T00:08:30.000Z", "2026-08-25T00:10:30.000Z"],
      ["LEFT", "2026-08-25T00:12:30.000Z", "2026-08-25T00:13:30.000Z"],
    ]);
  });

  it("adopts pre-login local records into the authenticated family scope", async () => {
    const baby = await createBaby();
    await repository.recordDiaper({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", hasUrine: true, hasStool: false });
    const familyId = "33333333-3333-4333-8333-333333333333";

    await CareRepository.adoptLocalScope(db, familyId);
    const familyRepository = new CareRepository(db, familyId);
    await familyRepository.initialize();
    const snapshot = await familyRepository.snapshot();

    expect(snapshot.babies).toHaveLength(1);
    expect(snapshot.events).toHaveLength(1);
    expect(snapshot.babies[0]).toMatchObject({ scopeId: familyId, version: 1 });
    expect(snapshot.events[0].scopeId).toBe(familyId);
    expect(snapshot.pendingCount).toBe(2);
    expect(await db.appState.get("local-family")).toBeUndefined();
  });

  it("blocks logout purge until pending records are acknowledged", async () => {
    const baby = await createBaby();
    const eventId = await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", consumedMl: 60, amountKnown: true });

    await expect(CareRepository.purgeScope(db, "local-family")).rejects.toThrow("동기화 대기");
    await db.localMutations.clear();
    await CareRepository.purgeScope(db, "local-family");

    expect(await db.babies.count()).toBe(0);
    expect(await db.careEvents.count()).toBe(0);
    expect(await db.feedingDetails.get(eventId)).toBeUndefined();
  });

  it("rejects cross-scope diaper updates and event deletions", async () => {
    const baby = await createBaby();
    const diaperId = await repository.recordDiaper({ babyId: baby.id, occurredAt: "2026-08-25T00:00:00.000Z", hasUrine: true, hasStool: false });
    const otherScopeRepo = new CareRepository(db, "other-family-scope");

    await expect(otherScopeRepo.addToDiaper(diaperId, "stool")).rejects.toThrow("Diaper record not found");
    await expect(otherScopeRepo.deleteEvent(diaperId)).rejects.toThrow("Record not found");
    await expect(otherScopeRepo.restoreEvent(diaperId)).rejects.toThrow("Record not found");
    expect(await db.diaperDetails.get(diaperId)).toMatchObject({ hasUrine: true, hasStool: false });
    expect((await db.careEvents.get(diaperId))?.deletedAt).toBeNull();
  });

  it("updates a baby profile and queues an UPDATE BABY mutation while rejecting invalid inputs", async () => {
    const baby = await createBaby("하루");
    const updated = await repository.updateBaby({
      babyId: baby.id,
      displayName: " 하윤 ",
      birthDate: "2026-08-19",
      birthTime: "09:15",
    });

    expect(updated).toMatchObject({
      id: baby.id,
      displayName: "하윤",
      birthDate: "2026-08-19",
      birthTime: "09:15",
      version: 2,
    });
    // CREATE and UPDATE can share a createdAt millisecond, so do not depend on their order.
    const babyMutations = await db.localMutations.where("entityId").equals(baby.id).toArray();
    expect(babyMutations).toContainEqual(expect.objectContaining({ operation: "UPDATE", entityType: "BABY", baseVersion: 1 }));

    await expect(repository.updateBaby({ babyId: baby.id, displayName: "하윤", birthDate: "2026-02-30", birthTime: null })).rejects.toThrow("Birth date");
    await expect(repository.updateBaby({ babyId: baby.id, displayName: "하윤", birthDate: "2026-08-19", birthTime: "25:00" })).rejects.toThrow("Birth time");
    await expect(repository.updateBaby({ babyId: baby.id, displayName: "a".repeat(81), birthDate: "2026-08-19", birthTime: null })).rejects.toThrow("80");
    const otherScopeRepo = new CareRepository(db, "other-family-scope");
    await expect(otherScopeRepo.updateBaby({ babyId: baby.id, displayName: "다른 이름", birthDate: "2026-08-19", birthTime: null })).rejects.toThrow("Baby not found");
  });
});
