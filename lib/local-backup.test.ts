import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { HaruwaDatabase } from "./local-db";
import { collectLocalBackup, decryptLocalBackup, encryptLocalBackup, restoreLocalBackup, summarizeBackupBabies, summarizeLocalBackup } from "./local-backup";

const databases: HaruwaDatabase[] = [];

afterEach(async () => {
  await Promise.all(databases.map((database) => database.delete()));
  databases.length = 0;
});

describe("local rescue backup", () => {
  it("collects every scope and summarizes active care records", async () => {
    const database = new HaruwaDatabase(`backup-${crypto.randomUUID()}`);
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
    const database = new HaruwaDatabase(`encrypted-${crypto.randomUUID()}`);
    databases.push(database);
    await database.open();
    const backup = await collectLocalBackup(database);

    const encrypted = await encryptLocalBackup(backup, "family-safe-password");
    const restored = await decryptLocalBackup(encrypted, "family-safe-password");

    expect(encrypted.ciphertext).not.toContain("HARUWA_LOCAL_BACKUP");
    expect(restored).toEqual(backup);
    await expect(decryptLocalBackup(encrypted, "wrong-password")).rejects.toBeTruthy();
  });

  it("restores only selected babies into a fresh family with a new mutation queue", async () => {
    const source = new HaruwaDatabase(`restore-source-${crypto.randomUUID()}`);
    const target = new HaruwaDatabase(`restore-target-${crypto.randomUUID()}`);
    databases.push(source, target);
    await Promise.all([source.open(), target.open()]);
    await source.babies.bulkAdd([
      { id: "baby-recorded", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 3, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-26T00:00:00.000Z", archivedAt: null },
      { id: "baby-empty", scopeId: "old-family", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-25T00:00:00.000Z", updatedAt: "2026-08-25T00:00:00.000Z", archivedAt: null },
    ]);
    await source.careEvents.add({ id: "event-feed", scopeId: "old-family", babyId: "baby-recorded", eventType: "FEEDING", occurredAt: "2026-08-26T01:00:00.000Z", endedAt: null, note: null, version: 2, createdAt: "2026-08-26T01:00:00.000Z", updatedAt: "2026-08-26T01:10:00.000Z", deletedAt: null });
    await source.feedingDetails.add({ eventId: "event-feed", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false });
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

  it("refuses to merge a backup into a non-empty family", async () => {
    const source = new HaruwaDatabase(`restore-nonempty-source-${crypto.randomUUID()}`);
    const target = new HaruwaDatabase(`restore-nonempty-target-${crypto.randomUUID()}`);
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
});
