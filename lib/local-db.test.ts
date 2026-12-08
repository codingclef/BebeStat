import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { BebeStatDatabase } from "./local-db";

let databaseName = "";

afterEach(async () => {
  if (databaseName) await Dexie.delete(databaseName);
});

describe("BebeStatDatabase migrations", () => {
  it("adds the v10 interval store without rewriting a v9 active feeding or pending edits", async () => {
    databaseName = `haruwa-migration-v10-${crypto.randomUUID()}`;
    const legacy = new Dexie(databaseName);
    legacy.version(9).stores({
      appState: "scopeId",
      careEvents: "id, [scopeId+babyId], [scopeId+occurredAt], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingSegments: "id, eventId, [eventId+sequence]",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
    });
    await legacy.open();
    const startedAt = "2026-12-07T01:00:00.000Z";
    const timer = { eventId: "feeding", babyId: "baby", startedAt, activeSide: "LEFT", paused: false };
    const appState = { scopeId: "family", activeBabyId: "baby", activeTimers: [timer], deviceId: "device", updatedAt: startedAt };
    const event = { id: "feeding", scopeId: "family", babyId: "baby", eventType: "FEEDING", occurredAt: startedAt, endedAt: null };
    const segment = { id: "segment", eventId: "feeding", side: "LEFT", sequence: 1, startedAt, endedAt: null };
    const pending = { id: "pending", scopeId: "family", entityId: "feeding", entityType: "CARE_EVENT", operation: "CREATE", createdAt: startedAt };
    await Promise.all([
      legacy.table("appState").put(appState), legacy.table("careEvents").put(event),
      legacy.table("feedingSegments").put(segment), legacy.table("localMutations").put(pending),
    ]);
    legacy.close();

    const current = new BebeStatDatabase(databaseName);
    await current.open();
    expect(await current.feedingIntervals.count()).toBe(0);
    expect(await current.appState.get("family")).toEqual(appState);
    expect(await current.careEvents.get("feeding")).toEqual(event);
    expect(await current.feedingSegments.get("segment")).toEqual(segment);
    expect(await current.localMutations.toArray()).toEqual([pending]);
    current.close();
  });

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

    const current = new BebeStatDatabase(databaseName);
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
