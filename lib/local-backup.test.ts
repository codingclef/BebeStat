import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { HaruwaDatabase } from "./local-db";
import { collectLocalBackup, decryptLocalBackup, encryptLocalBackup, summarizeLocalBackup } from "./local-backup";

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
});
