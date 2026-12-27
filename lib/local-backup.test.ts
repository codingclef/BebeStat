import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { BebeStatDatabase } from "./local-db";
import { analyzeLocalBackupMerge, backupFileName, buildMergedLocalBackup, collectLocalBackup, decryptLocalBackup, encryptLocalBackup, restoreLocalBackup, summarizeBackupBabies, summarizeLocalBackup, type EncryptedLocalBackup, type LocalBackupPayload } from "./local-backup";

const databases: BebeStatDatabase[] = [];

function backupFixture(name: string, babies: LocalBackupPayload["tables"]["babies"], careEvents: LocalBackupPayload["tables"]["careEvents"], details: Partial<Pick<LocalBackupPayload["tables"], "feedingDetails" | "feedingSegments" | "diaperDetails" | "measurementDetails" | "healthObservationItems">> = {}): LocalBackupPayload {
  return {
    format: "BEBESTAT_LOCAL_BACKUP",
    version: 1,
    exportedAt: "2026-08-27T00:00:00.000Z",
    database: { name, schemaVersion: 2 },
    tables: {
      babies,
      careEvents,
      feedingDetails: details.feedingDetails ?? [],
      feedingSegments: details.feedingSegments ?? [],
      diaperDetails: details.diaperDetails ?? [],
      measurementDetails: details.measurementDetails ?? [],
      healthObservationItems: details.healthObservationItems ?? [],
      appState: [],
      localMutations: [],
      syncStates: [],
      localConflicts: [],
    },
  };
}

afterEach(async () => {
  await Promise.all(databases.map((database) => database.delete()));
  databases.length = 0;
});

describe("local rescue backup", () => {
  it("collects every scope and summarizes active care records", async () => {
    const database = new BebeStatDatabase(`backup-${crypto.randomUUID()}`);
    databases.push(database);
    await database.open();

    await database.babies.bulkAdd([
      { id: "baby-a", scopeId: "family-a", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null },
      { id: "baby-b", scopeId: "local-family", displayName: "아기 1", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null },
    ]);
    await database.careEvents.bulkAdd([
      { id: "event-feed", scopeId: "family-a", babyId: "baby-a", eventType: "FEEDING", occurredAt: "2026-08-26T01:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-26T01:00:00.000Z", updatedAt: "2026-08-26T01:00:00.000Z", deletedAt: null },
      { id: "event-diaper", scopeId: "local-family", babyId: "baby-b", eventType: "DIAPER", occurredAt: "2026-08-26T02:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-26T02:00:00.000Z", updatedAt: "2026-08-26T02:00:00.000Z", deletedAt: null },
      { id: "event-deleted", scopeId: "family-a", babyId: "baby-a", eventType: "DIAPER", occurredAt: "2026-08-26T03:00:00.000Z", endedAt: null, note: null, version: 2, createdAt: "2026-08-26T03:00:00.000Z", updatedAt: "2026-08-26T03:10:00.000Z", deletedAt: "2026-08-26T03:10:00.000Z" },
    ]);

    const backup = await collectLocalBackup(database);
    const summary = summarizeLocalBackup(backup);

    expect(backup.tables.babies).toHaveLength(2);
    expect(backup.tables.careEvents).toHaveLength(3);
    expect(summary).toMatchObject({ babyCount: 2, activeEventCount: 2, feedingCount: 1, diaperCount: 1, deletedEventCount: 1 });
    expect(summary.firstOccurredAt).toBe("2026-08-26T01:00:00.000Z");
    expect(summary.lastOccurredAt).toBe("2026-08-26T02:00:00.000Z");
  });

  it("encrypts and decrypts a backup with the chosen password", async () => {
    const database = new BebeStatDatabase(`encrypted-${crypto.randomUUID()}`);
    databases.push(database);
    await database.open();
    const backup = await collectLocalBackup(database);

    const encrypted = await encryptLocalBackup(backup, "family-safe-password");
    const restored = await decryptLocalBackup(encrypted, "family-safe-password");

    expect(encrypted.format).toBe("BEBESTAT_ENCRYPTED_BACKUP");
    expect(backup.format).toBe("BEBESTAT_LOCAL_BACKUP");
    expect(encrypted.ciphertext).not.toContain(backup.format);
    expect(restored).toEqual(backup);
    await expect(decryptLocalBackup(encrypted, "wrong-password")).rejects.toBeTruthy();
  });

  it("rejects a retired encrypted backup before deriving a key", async () => {
    const oldEnvelope = { format: "HARUWA_ENCRYPTED_BACKUP", version: 1 } as unknown as EncryptedLocalBackup;
    await expect(decryptLocalBackup(oldEnvelope, "test-password")).rejects.toThrow("BACKUP_FORMAT_UNSUPPORTED");
  });

  it("names new files with the BebeStat extension", () => {
    expect(backupFileName("2026-12-07T09:10:11.123Z"))
      .toBe("bebestat-device-backup-2026-12-07T09-10-11-123Z.bebestat-backup");
  });

  it("restores only selected babies into a fresh family with a new mutation queue", async () => {
    const source = new BebeStatDatabase(`restore-source-${crypto.randomUUID()}`);
    const target = new BebeStatDatabase(`restore-target-${crypto.randomUUID()}`);
    databases.push(source, target);
    await Promise.all([source.open(), target.open()]);
    await source.babies.bulkAdd([
      { id: "baby-recorded", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 3, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-26T00:00:00.000Z", archivedAt: null },
      { id: "baby-empty", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-25T00:00:00.000Z", updatedAt: "2026-08-25T00:00:00.000Z", archivedAt: null },
    ]);
    await source.careEvents.add({ id: "event-feed", scopeId: "old-family", babyId: "baby-recorded", eventType: "FEEDING", occurredAt: "2026-08-26T01:00:00.000Z", endedAt: null, note: null, version: 2, createdAt: "2026-08-26T01:00:00.000Z", updatedAt: "2026-08-26T01:10:00.000Z", deletedAt: null });
    await source.feedingDetails.add({ eventId: "event-feed", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null });
    await source.feedingSegments.add({ id: "segment-left", eventId: "event-feed", side: "LEFT", startedAt: "2026-08-26T01:00:00.000Z", endedAt: null, sequence: 1 });
    await source.appState.add({ scopeId: "old-family", activeBabyId: "baby-recorded", activeTimers: [], deviceId: "old-device", updatedAt: "2026-08-26T01:10:00.000Z" });
    await target.appState.add({ scopeId: "new-family", activeBabyId: null, activeTimers: [], deviceId: "new-device", updatedAt: "2026-08-27T00:00:00.000Z" });

    const backup = await collectLocalBackup(source);
    expect(summarizeBackupBabies(backup).map((baby) => [baby.id, baby.activeEventCount])).toEqual([["baby-recorded", 1], ["baby-empty", 0]]);
    const result = await restoreLocalBackup(target, backup, "new-family", ["baby-recorded"]);

    expect(result).toEqual({ babyCount: 1, eventCount: 1, mutationCount: 2 });
    expect(await target.babies.toArray()).toEqual([expect.objectContaining({ id: "baby-recorded", scopeId: "new-family", version: 3 })]);
    expect(await target.careEvents.toArray()).toEqual([expect.objectContaining({ id: "event-feed", scopeId: "new-family", babyId: "baby-recorded", version: 2, endedAt: backup.exportedAt })]);
    expect(await target.feedingSegments.toArray()).toEqual([expect.objectContaining({ id: "segment-left", endedAt: backup.exportedAt })]);
    const restoredMutations = await target.localMutations.toArray();
    restoredMutations.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    expect(restoredMutations).toEqual([
      expect.objectContaining({ entityId: "baby-recorded", entityType: "BABY", operation: "CREATE", baseVersion: null, attempts: 0 }),
      expect.objectContaining({ entityId: "event-feed", entityType: "CARE_EVENT", operation: "CREATE", baseVersion: null, attempts: 0 }),
    ]);
    expect(await target.appState.get("new-family")).toEqual(expect.objectContaining({ activeBabyId: "baby-recorded", activeTimers: [], deviceId: "new-device" }));
  });

  it("backs up and restores v0.2 detail tables while accepting older version-1 files", async () => {
    const source = new BebeStatDatabase(`restore-v02-source-${crypto.randomUUID()}`);
    const target = new BebeStatDatabase(`restore-v02-target-${crypto.randomUUID()}`);
    databases.push(source, target);
    await Promise.all([source.open(), target.open()]);
    const baby = { id: "baby-v02", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };
    const measurement = { id: "measurement-event", scopeId: "old-family", babyId: baby.id, eventType: "MEASUREMENT" as const, occurredAt: "2026-08-28T00:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-28T00:00:00.000Z", updatedAt: "2026-08-28T00:00:00.000Z", deletedAt: null };
    const observation = { ...measurement, id: "observation-event", eventType: "OBSERVATION" as const, occurredAt: "2026-08-28T01:00:00.000Z" };
    await source.babies.add(baby);
    await source.careEvents.bulkAdd([measurement, observation]);
    await source.measurementDetails.add({ eventId: measurement.id, kind: "TEMPERATURE", value: 37.1, unit: "CELSIUS", measuredAtFacility: false });
    await source.healthObservationItems.add({ id: "observation-item", eventId: observation.id, code: "RASH", value: "PRESENT" });
    await target.appState.add({ scopeId: "new-family", activeBabyId: null, activeTimers: [], deviceId: "new-device", updatedAt: "2026-08-28T02:00:00.000Z" });

    const backup = await collectLocalBackup(source);
    expect(backup.tables.measurementDetails).toHaveLength(1);
    expect(backup.tables.healthObservationItems).toHaveLength(1);
    await restoreLocalBackup(target, backup, "new-family", [baby.id]);
    expect(await target.measurementDetails.toArray()).toEqual([expect.objectContaining({ value: 37.1, unit: "CELSIUS" })]);
    expect(await target.healthObservationItems.toArray()).toEqual([expect.objectContaining({ code: "RASH" })]);

    const older = backupFixture("old-v01", [baby], []);
    delete older.tables.measurementDetails;
    delete older.tables.healthObservationItems;
    expect(summarizeLocalBackup(older).activeEventCount).toBe(0);
  });

  it("restores bottle records from backups created before feeding duration existed", async () => {
    const target = new BebeStatDatabase(`restore-legacy-bottle-${crypto.randomUUID()}`);
    databases.push(target);
    await target.open();
    await target.appState.add({ scopeId: "new-family", activeBabyId: null, activeTimers: [], deviceId: "new-device", updatedAt: "2026-09-02T00:00:00.000Z" });

    const baby = { id: "baby-legacy", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };
    const event = { id: "event-legacy-bottle", scopeId: "old-family", babyId: baby.id, eventType: "FEEDING" as const, occurredAt: "2026-09-01T01:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-09-01T01:00:00.000Z", updatedAt: "2026-09-01T01:00:00.000Z", deletedAt: null };
    const legacyDetail = {
      eventId: event.id,
      method: "BOTTLE" as const,
      milkType: "FORMULA" as const,
      offeredMl: 80,
      consumedMl: 80,
      amountKnown: true,
    } as unknown as LocalBackupPayload["tables"]["feedingDetails"][number];
    const backup = backupFixture("legacy-bottle", [baby], [event], { feedingDetails: [legacyDetail] });

    await restoreLocalBackup(target, backup, "new-family", [baby.id]);

    expect(await target.feedingDetails.get(event.id)).toEqual(expect.objectContaining({
      eventId: event.id,
      consumedMl: 80,
      durationSeconds: null,
    }));
  });

  it("refuses to merge a backup into a non-empty family", async () => {
    const source = new BebeStatDatabase(`restore-nonempty-source-${crypto.randomUUID()}`);
    const target = new BebeStatDatabase(`restore-nonempty-target-${crypto.randomUUID()}`);
    databases.push(source, target);
    await Promise.all([source.open(), target.open()]);
    const baby = { id: "backup-baby", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null } as const;
    await source.babies.add(baby);
    await target.babies.add({ ...baby, id: "existing-baby", scopeId: "new-family" });
    await target.appState.add({ scopeId: "new-family", activeBabyId: "existing-baby", activeTimers: [], deviceId: "new-device", updatedAt: "2026-08-27T00:00:00.000Z" });

    await expect(restoreLocalBackup(target, await collectLocalBackup(source), "new-family", ["backup-baby"]))
      .rejects.toThrow("RESTORE_TARGET_NOT_EMPTY");
    expect(await target.babies.count()).toBe(1);
    expect(await target.localMutations.count()).toBe(0);
  });

  it("merges exact event UUIDs and duplicate baby profiles across device backups", () => {
    const recordedBaby = { id: "baby-recorded", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 2, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-26T00:00:00.000Z", archivedAt: null };
    const emptyBaby = { ...recordedBaby, id: "baby-empty", version: 1, createdAt: "2026-08-25T00:00:00.000Z" };
    const feedingEvent = { id: "event-feed", scopeId: "old-family", babyId: recordedBaby.id, eventType: "FEEDING" as const, occurredAt: "2026-08-26T01:00:00.000Z", endedAt: "2026-08-26T01:05:00.000Z", note: null, version: 1, createdAt: "2026-08-26T01:00:00.000Z", updatedAt: "2026-08-26T01:05:00.000Z", deletedAt: null };
    const feedingDetail = { eventId: feedingEvent.id, method: "BREAST" as const, milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null };
    const segment = { id: "segment-left", eventId: feedingEvent.id, side: "LEFT" as const, startedAt: "2026-08-26T01:00:00.000Z", endedAt: "2026-08-26T01:05:00.000Z", sequence: 1 };
    const first = backupFixture("wife", [recordedBaby], [feedingEvent], { feedingDetails: [feedingDetail], feedingSegments: [segment] });
    const second = backupFixture("owner", [recordedBaby, emptyBaby], [feedingEvent], { feedingDetails: [feedingDetail], feedingSegments: [segment] });

    const preview = analyzeLocalBackupMerge([{ id: "wife", label: "wife.backup", backup: first }, { id: "owner", label: "owner.backup", backup: second }]);

    expect(preview).toMatchObject({ inputActiveEventCount: 2, exactDuplicateEventCount: 1, uniqueActiveEventCount: 1 });
    expect(preview.babyGroups).toEqual([expect.objectContaining({ canonicalBabyId: "baby-recorded", babyIds: ["baby-recorded", "baby-empty"], activeEventCount: 1 })]);
    expect(preview.duplicateCandidates).toHaveLength(0);
    const merged = buildMergedLocalBackup(preview, [preview.babyGroups[0].id], {});
    expect(merged.tables.babies).toEqual([expect.objectContaining({ id: "baby-recorded" })]);
    expect(merged.tables.careEvents).toEqual([expect.objectContaining({ id: "event-feed", babyId: "baby-recorded" })]);
    expect(merged.tables.feedingSegments).toHaveLength(1);
  });

  it("requires an explicit decision for likely duplicate records with different UUIDs", () => {
    const wifeBaby = { id: "baby-wife", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-26T00:00:00.000Z", archivedAt: null };
    const ownerBaby = { ...wifeBaby, id: "baby-owner", createdAt: "2026-08-25T00:00:00.000Z" };
    const wifeEvent = { id: "event-wife", scopeId: "old-family", babyId: wifeBaby.id, eventType: "DIAPER" as const, occurredAt: "2026-08-26T02:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-26T02:00:00.000Z", updatedAt: "2026-08-26T02:00:00.000Z", deletedAt: null };
    const ownerEvent = { ...wifeEvent, id: "event-owner", babyId: ownerBaby.id, occurredAt: "2026-08-26T02:01:00.000Z", createdAt: "2026-08-26T02:01:00.000Z", updatedAt: "2026-08-26T02:01:00.000Z" };
    const wifeDiaper = { eventId: wifeEvent.id, hasUrine: true, hasStool: false, urineAmount: "MEDIUM" as const, stoolAmount: null, stoolColor: null, stoolConsistency: null };
    const ownerDiaper = { ...wifeDiaper, eventId: ownerEvent.id };
    const first = backupFixture("wife", [wifeBaby], [wifeEvent], { diaperDetails: [wifeDiaper] });
    const second = backupFixture("owner", [ownerBaby], [ownerEvent], { diaperDetails: [ownerDiaper] });
    const preview = analyzeLocalBackupMerge([{ id: "wife", label: "wife.backup", backup: first }, { id: "owner", label: "owner.backup", backup: second }]);
    const groupId = preview.babyGroups[0].id;
    const candidate = preview.duplicateCandidates[0];

    expect(preview.babyGroups).toEqual([expect.objectContaining({ babyIds: ["baby-wife", "baby-owner"], activeEventCount: 2 })]);
    expect(candidate).toMatchObject({ kind: "DIAPER", eventIds: ["event-wife", "event-owner"] });
    expect(() => buildMergedLocalBackup(preview, [groupId], {})).toThrow("BACKUP_DUPLICATE_DECISION_REQUIRED");
    expect(buildMergedLocalBackup(preview, [groupId], { [candidate.id]: "KEEP" }).tables.careEvents).toHaveLength(2);
    const merged = buildMergedLocalBackup(preview, [groupId], { [candidate.id]: "MERGE" });
    expect(merged.tables.careEvents).toHaveLength(1);
    expect(merged.tables.careEvents[0].babyId).toBe("baby-wife");
    expect(merged.tables.diaperDetails).toHaveLength(1);
  });

  it("merges a sleep finish and classification from separate backups, including an explicit clear", () => {
    const start = "2026-08-26T10:30:00.000Z";
    const end = "2026-08-26T21:30:00.000Z";
    const baby = { id: "baby", scopeId: "family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: start, updatedAt: start, archivedAt: null };
    const open = { id: "sleep", scopeId: baby.scopeId, babyId: baby.id, eventType: "SLEEP" as const, occurredAt: start, endedAt: null, note: null, version: 4, createdAt: start, updatedAt: start, deletedAt: null };
    const closed = { ...open, endedAt: end, updatedAt: end, version: 2 };
    const classified = { ...open, sleepKind: "NIGHT" as const, sleepKindEditedAt: start, sleepKindEditId: crypto.randomUUID() };
    const merge = (...events: LocalBackupPayload["tables"]["careEvents"]) => {
      const preview = analyzeLocalBackupMerge(events.map((event, index) => ({
        id: String(index), label: String(index), backup: backupFixture(String(index), [baby], [event]),
      })));
      return buildMergedLocalBackup(preview, [preview.babyGroups[0].id], {}).tables.careEvents[0];
    };
    expect(merge(classified, closed)).toMatchObject({ endedAt: end, sleepKind: "NIGHT" });
    expect(merge(closed, classified)).toMatchObject({ endedAt: end, sleepKind: "NIGHT" });
    expect(merge(classified, closed, { ...closed, sleepKind: null, sleepKindEditedAt: end, sleepKindEditId: crypto.randomUUID() }))
      .toMatchObject({ endedAt: end, sleepKind: null });
  });

  it("keeps the newest tombstone when the same event UUID exists in two backups", () => {
    const baby = { id: "baby-recorded", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };
    const active = { id: "event-diaper", scopeId: "old-family", babyId: baby.id, eventType: "DIAPER" as const, occurredAt: "2026-08-26T02:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-26T02:00:00.000Z", updatedAt: "2026-08-26T02:00:00.000Z", deletedAt: null };
    const deleted = { ...active, version: 2, updatedAt: "2026-08-26T02:05:00.000Z", deletedAt: "2026-08-26T02:05:00.000Z" };
    const preview = analyzeLocalBackupMerge([
      { id: "wife", label: "wife.backup", backup: backupFixture("wife", [baby], [active]) },
      { id: "owner", label: "owner.backup", backup: backupFixture("owner", [baby], [deleted]) },
    ]);

    expect(preview.babyGroups[0].activeEventCount).toBe(0);
    const merged = buildMergedLocalBackup(preview, [preview.babyGroups[0].id], {});
    expect(merged.tables.careEvents).toEqual([expect.objectContaining({ id: active.id, version: 2, deletedAt: deleted.deletedAt })]);
  });

  it("rejects a backup whose detail rows point to missing events", () => {
    const baby = { id: "baby-recorded", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };
    const invalid = backupFixture("invalid", [baby], [], {
      feedingDetails: [{ eventId: "missing-event", method: "BOTTLE", milkType: "FORMULA", offeredMl: 60, consumedMl: 60, amountKnown: true, durationSeconds: null }],
    });

    expect(() => analyzeLocalBackupMerge([{ id: "invalid", label: "invalid.backup", backup: invalid }])).toThrow("BACKUP_DATA_INVALID");
  });

  it("rejects an out-of-range measurement before it can poison a restored sync queue", () => {
    const baby = { id: "baby-recorded", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };
    const event = { id: "weight-event", scopeId: "old-family", babyId: baby.id, eventType: "MEASUREMENT" as const, occurredAt: "2026-08-30T00:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-30T00:00:00.000Z", updatedAt: "2026-08-30T00:00:00.000Z", deletedAt: null };
    const invalid = backupFixture("invalid-weight", [baby], [event], {
      measurementDetails: [{ eventId: event.id, kind: "WEIGHT", value: 30_230_000, unit: "G", measuredAtFacility: false }],
    });

    expect(() => analyzeLocalBackupMerge([{ id: "invalid", label: "invalid.backup", backup: invalid }])).toThrow("BACKUP_DATA_INVALID");
  });

  it("preserves valid/null baby.sex and rejects invalid baby.sex in backups", () => {
    const validBaby = { id: "baby-male", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-21", birthTime: null, birthTimezone: "Asia/Tokyo", sex: "MALE" as const, version: 1, createdAt: "2026-08-21T00:00:00.000Z", updatedAt: "2026-08-21T00:00:00.000Z", archivedAt: null };
    const preview = analyzeLocalBackupMerge([{ id: "valid", label: "valid.backup", backup: backupFixture("valid", [validBaby], []) }]);
    const merged = buildMergedLocalBackup(preview, [preview.babyGroups[0].id], {});
    expect(merged.tables.babies[0].sex).toBe("MALE");

    const invalidBaby = { ...validBaby, sex: "INVALID" as unknown as "MALE" };
    expect(() => analyzeLocalBackupMerge([{ id: "invalid", label: "invalid.backup", backup: backupFixture("invalid", [invalidBaby], []) }])).toThrow("BACKUP_DATA_INVALID");
  });
});
