import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { HaruwaDatabase } from "./local-db";

let databaseName = "";

afterEach(async () => {
  if (databaseName) await Dexie.delete(databaseName);
});

describe("HaruwaDatabase migrations", () => {
  it.each([4, 6])("rewinds the pull cursor once from schema v%i without changing pending records", async (version) => {
    databaseName = `haruwa-migration-${crypto.randomUUID()}`;
    const legacy = new Dexie(databaseName);
    legacy.version(version).stores({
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
      id: "event", scopeId: "family", babyId: "baby", eventType: "SLEEP",
      ...(version === 6 ? { createdBy: null, updatedBy: null } : {}),
      occurredAt: "2026-08-30T00:00:00.000Z", endedAt: null, note: null,
      version: 1, createdAt: "2026-08-30T00:00:00.000Z", updatedAt: "2026-08-30T00:00:00.000Z", deletedAt: null,
    });
    await legacy.table("syncStates").put({ scopeId: "family", status: "IDLE", lastPulledUpdatedAt: "2026-08-30T00:00:00.000Z", lastPulledId: "event" });
    await legacy.table("localMutations").put({ id: "pending", scopeId: "family", entityId: "event" });
    legacy.close();

    const current = new HaruwaDatabase(databaseName);
    await current.open();
    expect(await current.careEvents.get("event")).toMatchObject({ id: "event", endedAt: null, createdBy: null, updatedBy: null });
    expect(await current.careEvents.get("event")).not.toHaveProperty("sleepKind");
    expect(await current.syncStates.get("family")).toMatchObject({ lastPulledUpdatedAt: null, lastPulledId: null });
    expect(await current.localMutations.toArray()).toEqual([{ id: "pending", scopeId: "family", entityId: "event" }]);
    await current.syncStates.update("family", { lastPulledId: "event" });
    current.close();
    await current.open();
    expect(await current.syncStates.get("family")).toMatchObject({ lastPulledId: "event" });
    current.close();
  });
});
