import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { HaruwaDatabase } from "./local-db";

let databaseName = "";

afterEach(async () => {
  if (databaseName) await Dexie.delete(databaseName);
});

describe("HaruwaDatabase migrations", () => {
  it("keeps records and rewinds only the pull cursor when author metadata is introduced", async () => {
    databaseName = `haruwa-migration-${crypto.randomUUID()}`;
    const legacy = new Dexie(databaseName);
    legacy.version(4).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      careEvents: "id, [scopeId+babyId], [scopeId+occurredAt], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingDetails: "eventId, method",
      feedingSegments: "id, eventId, [eventId+sequence]",
      diaperDetails: "eventId",
      measurementDetails: "eventId, kind",
      healthObservationItems: "id, eventId, code",
      appState: "scopeId",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
      syncStates: "scopeId, status, lastSuccessfulSyncAt",
      localConflicts: "id, [scopeId+createdAt], entityId, entityType, resolvedAt",
    });
    await legacy.open();
    await legacy.table("careEvents").put({
      id: "event", scopeId: "family", babyId: "baby", eventType: "DIAPER",
      occurredAt: "2026-08-30T00:00:00.000Z", endedAt: null, note: null,
      version: 1, createdAt: "2026-08-30T00:00:00.000Z", updatedAt: "2026-08-30T00:00:00.000Z", deletedAt: null,
    });
    await legacy.table("syncStates").put({ scopeId: "family", status: "IDLE", lastPulledUpdatedAt: "2026-08-30T00:00:00.000Z", lastPulledId: "event" });
    legacy.close();

    const current = new HaruwaDatabase(databaseName);
    await current.open();
    expect(await current.careEvents.get("event")).toMatchObject({ id: "event", createdBy: null, updatedBy: null });
    expect(await current.syncStates.get("family")).toMatchObject({ lastPulledUpdatedAt: null, lastPulledId: null });
    expect(await current.localMutations.count()).toBe(0);
    current.close();
  });
});
