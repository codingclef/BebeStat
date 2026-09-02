import "fake-indexeddb/auto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CareRepository } from "./care-repository";
import { HaruwaDatabase } from "./local-db";
import { applyRemoteEvent, automaticSyncBackoffMs, AUTOMATIC_SYNC_INTERVAL_MS, MAX_MUTATION_GROUPS_PER_SYNC, pushMutations, releaseQuarantinedConflicts, synchronizeRestoredBacklog, synchronizeScope } from "./remote-sync";

const scopeId = "local-family";
let db: HaruwaDatabase;
let repository: CareRepository;

beforeEach(async () => {
  db = new HaruwaDatabase(`haruwa-sync-test-${crypto.randomUUID()}`);
  repository = new CareRepository(db, scopeId);
  await repository.initialize();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  db.close();
  await db.delete();
});

async function pendingBottle() {
  const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
  const eventId = await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-26T00:00:00.000Z", consumedMl: 60, amountKnown: true });
  await db.localMutations.where("entityType").equals("BABY").delete();
  return { baby, eventId };
}

function clientWithRpc(rpc: ReturnType<typeof vi.fn>) {
  return { rpc } as unknown as SupabaseClient;
}

describe("pushMutations conflict safety", () => {
  it("polls visible devices at a bounded 30-second interval", () => {
    expect(AUTOMATIC_SYNC_INTERVAL_MS).toBe(30_000);
  });

  it("uses the additive v3 RPC only for bottle details that carry duration semantics", async () => {
    const { eventId } = await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: { _syncOutcome: "APPLIED" }, error: null });

    await pushMutations(db, clientWithRpc(rpc), scopeId);

    expect(rpc).toHaveBeenCalledWith("sync_care_event_v3", expect.objectContaining({
      p_payload: expect.objectContaining({ feeding: expect.objectContaining({ eventId, durationSeconds: null }) }),
    }));
  });

  it("uses bounded exponential backoff", () => {
    expect([1, 2, 3, 4, 5, 6, 100].map(automaticSyncBackoffMs)).toEqual([
      30_000, 120_000, 300_000, 900_000, 1_800_000, 1_800_000, 1_800_000,
    ]);
  });

  it("isolates an invalid local measurement and still pushes later valid records", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.where("entityType").equals("BABY").delete();
    const invalidId = await repository.recordMeasurement({ babyId: baby.id, occurredAt: "2026-08-26T00:00:00.000Z", kind: "WEIGHT", value: 3_300, measuredAtFacility: false });
    await db.measurementDetails.update(invalidId, { value: 30_230_000 });
    const validId = await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-26T01:00:00.000Z", consumedMl: 60, amountKnown: true });
    const rpc = vi.fn().mockResolvedValue({ data: { _syncOutcome: "APPLIED" }, error: null });

    await pushMutations(db, clientWithRpc(rpc), scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(validId).count()).toBe(0);
    const blocked = await db.localMutations.where("entityId").equals(invalidId).toArray();
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ attempts: 0, lastError: "LOCAL_VALIDATION:MEASUREMENT_VALUE_OUT_OF_RANGE" });
  });

  it("isolates structurally invalid bottle data without retrying or blocking other records", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.where("entityType").equals("BABY").delete();
    const invalidId = await repository.recordBottle({ babyId: baby.id, occurredAt: "2026-08-26T00:00:00.000Z", consumedMl: 60, amountKnown: true });
    await db.feedingDetails.update(invalidId, { consumedMl: -1 });
    const validId = await repository.recordDiaper({ babyId: baby.id, occurredAt: "2026-08-26T01:00:00.000Z", hasUrine: true, hasStool: false });
    const rpc = vi.fn().mockResolvedValue({ data: { _syncOutcome: "APPLIED" }, error: null });

    await pushMutations(db, clientWithRpc(rpc), scopeId);
    await pushMutations(db, clientWithRpc(rpc), scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(validId).count()).toBe(0);
    expect(await db.localMutations.where("entityId").equals(invalidId).first()).toMatchObject({
      attempts: 0,
      lastError: "LOCAL_VALIDATION:BOTTLE_AMOUNT_INVALID",
    });
  });

  it("quarantines a version conflict and never sends it again", async () => {
    const { eventId } = await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "VERSION_CONFLICT" } });
    const client = clientWithRpc(rpc);

    await pushMutations(db, client, scopeId);
    await pushMutations(db, client, scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    const conflicts = await db.localConflicts.where("entityId").equals(eventId).toArray();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ entityType: "CARE_EVENT", remotePayload: null, resolvedAt: null });
  });

  it("recognizes the dedicated server conflict without retrying it", async () => {
    const { eventId } = await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "P0001", message: "SYNC_CONFLICT" } });
    const client = clientWithRpc(rpc);

    await pushMutations(db, client, scopeId);
    await pushMutations(db, client, scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    expect(await db.localConflicts.where("entityId").equals(eventId).count()).toBe(1);
  });

  it("bounds every legacy conflict to one RPC per distinct local edit", async () => {
    const { baby, eventId } = await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "VERSION_CONFLICT" } });
    const client = clientWithRpc(rpc);
    await pushMutations(db, client, scopeId);

    await repository.updateEvent({ eventId, babyId: baby.id, occurredAt: "2026-08-26T00:10:00.000Z", note: "수정" });
    await pushMutations(db, client, scopeId);

    expect(rpc).toHaveBeenCalledTimes(2);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    const conflict = await db.localConflicts.where("entityId").equals(eventId).first();
    expect(conflict?.localPayload).toMatchObject({ event: { version: 2, note: "수정" } });
  });

  it("treats a stale last-edit-wins result as completed work", async () => {
    const { eventId } = await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: { _syncOutcome: "STALE_IGNORED" }, error: null });
    const client = clientWithRpc(rpc);

    await pushMutations(db, client, scopeId);
    await pushMutations(db, client, scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    expect(await db.localConflicts.where("entityId").equals(eventId).count()).toBe(0);
  });

  it("releases a legacy conflict once and never recreates it on a normal LWW result", async () => {
    const { eventId } = await pendingBottle();
    const legacyRpc = vi.fn().mockResolvedValue({ data: null, error: { code: "P0001", message: "SYNC_CONFLICT" } });
    await pushMutations(db, clientWithRpc(legacyRpc), scopeId);

    await releaseQuarantinedConflicts(db, scopeId);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(1);
    expect(await db.localConflicts.where("entityId").equals(eventId).filter((item) => !item.resolvedAt).count()).toBe(0);

    const lwwRpc = vi.fn().mockResolvedValue({ data: { _syncOutcome: "STALE_IGNORED" }, error: null });
    await pushMutations(db, clientWithRpc(lwwRpc), scopeId);
    await pushMutations(db, clientWithRpc(lwwRpc), scopeId);

    expect(lwwRpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    expect(await db.localConflicts.where("entityId").equals(eventId).filter((item) => !item.resolvedAt).count()).toBe(0);
  });

  it("terminates a released legacy conflict when an old server rejects the migration retry", async () => {
    const { eventId } = await pendingBottle();
    const conflictingRpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "VERSION_CONFLICT" } });
    const client = clientWithRpc(conflictingRpc);

    await pushMutations(db, client, scopeId);
    await releaseQuarantinedConflicts(db, scopeId);
    const released = await db.localMutations.where("entityId").equals(eventId).first();
    expect(released?.originConflictId).toBeTruthy();

    conflictingRpc.mockClear();
    await pushMutations(db, client, scopeId);
    await releaseQuarantinedConflicts(db, scopeId);
    await pushMutations(db, client, scopeId);

    expect(conflictingRpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    expect(await db.localConflicts.where("entityId").equals(eventId).filter((item) => !item.resolvedAt).count()).toBe(0);
  });

  it("keeps a newer user edit distinct from a released legacy conflict", async () => {
    const { baby, eventId } = await pendingBottle();
    const conflictingRpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "VERSION_CONFLICT" } });
    const client = clientWithRpc(conflictingRpc);

    await pushMutations(db, client, scopeId);
    await releaseQuarantinedConflicts(db, scopeId);
    await repository.updateEvent({ eventId, babyId: baby.id, occurredAt: "2026-08-26T00:20:00.000Z", note: "새 수정" });
    await pushMutations(db, client, scopeId);

    const unresolved = await db.localConflicts.where("entityId").equals(eventId).filter((item) => !item.resolvedAt).toArray();
    expect(unresolved).toHaveLength(1);
    expect(unresolved[0].localPayload).toMatchObject({ event: { note: "새 수정" } });
  });

  it("sends the final local edit id as the deterministic tie breaker", async () => {
    const { baby, eventId } = await pendingBottle();
    await repository.updateEvent({ eventId, babyId: baby.id, occurredAt: "2026-08-26T00:00:00.000Z", note: "latest" });
    const pending = await db.localMutations.where("entityId").equals(eventId).sortBy("createdAt");
    const rpc = vi.fn().mockResolvedValue({ data: { _syncOutcome: "APPLIED" }, error: null });

    await pushMutations(db, clientWithRpc(rpc), scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_payload: { editId: pending.at(-1)?.id } });
  });

  it("sends v0.2 details through the bounded wrapper in one grouped RPC", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.clear();
    const eventId = await repository.recordMeasurement({ babyId: baby.id, occurredAt: "2026-08-28T00:00:00.000Z", kind: "TEMPERATURE", value: 37.2, measuredAtFacility: false });
    const rpc = vi.fn().mockResolvedValue({ data: { _syncOutcome: "APPLIED" }, error: null });

    await pushMutations(db, clientWithRpc(rpc), scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][0]).toBe("sync_care_event_v2");
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_payload: { event: { id: eventId, eventType: "MEASUREMENT" }, measurement: { kind: "TEMPERATURE", value: 37.2, unit: "CELSIUS" }, observations: [] } });
    expect(await db.localMutations.count()).toBe(0);
  });

  it("does not resurrect a mutation when another tab already synced it", async () => {
    const { eventId } = await pendingBottle();
    let calls = 0;
    let releaseBoth!: () => void;
    const bothStarted = new Promise<void>((resolve) => { releaseBoth = resolve; });
    const rpc = vi.fn().mockImplementation(async () => {
      calls += 1;
      const call = calls;
      if (calls === 2) releaseBoth();
      await bothStarted;
      if (call === 2) await new Promise((resolve) => setTimeout(resolve, 0));
      return call === 1
        ? { data: {}, error: null }
        : { data: null, error: { code: "40001", message: "VERSION_CONFLICT" } };
    });
    const client = clientWithRpc(rpc);

    await Promise.all([pushMutations(db, client, scopeId), pushMutations(db, client, scopeId)]);

    expect(rpc).toHaveBeenCalledTimes(2);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    expect(await db.localConflicts.where("entityId").equals(eventId).count()).toBe(0);
  });

  it("removes an orphaned mutation without calling Supabase", async () => {
    const { eventId } = await pendingBottle();
    await db.careEvents.delete(eventId);
    const rpc = vi.fn();

    await pushMutations(db, clientWithRpc(rpc), scopeId);

    expect(rpc).not.toHaveBeenCalled();
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
  });

  it("keeps a transient failure queued without resurrecting stale rows", async () => {
    const { eventId } = await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "503", message: "temporarily unavailable" } });

    await expect(pushMutations(db, clientWithRpc(rpc), scopeId)).rejects.toMatchObject({ code: "503" });

    const pending = await db.localMutations.where("entityId").equals(eventId).toArray();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ attempts: 1, lastError: "temporarily unavailable" });
  });

  it("persists the failure backoff so reloads and other tabs cannot reset it", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "503", message: "temporarily unavailable" } });
    const startedAt = Date.now();

    await expect(synchronizeScope(db, clientWithRpc(rpc), scopeId)).rejects.toMatchObject({ code: "503" });

    const state = await db.syncStates.get(scopeId);
    expect(state).toMatchObject({ status: "ERROR", consecutiveFailures: 1, lastError: "동기화에 실패했어요" });
    expect(new Date(state!.nextAutomaticSyncAt!).getTime()).toBeGreaterThanOrEqual(startedAt + 30_000);
    expect(new Date(state!.nextAutomaticSyncAt!).getTime()).toBeLessThanOrEqual(Date.now() + 30_000);
  });

  it("caps one sync pass to protect the remote database from a large local backlog", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.where("entityType").equals("BABY").delete();
    for (let index = 0; index < MAX_MUTATION_GROUPS_PER_SYNC + 5; index += 1) {
      await repository.recordBottle({ babyId: baby.id, occurredAt: new Date(1_788_000_000_000 + index * 60_000).toISOString(), consumedMl: 60, amountKnown: true });
    }
    const rpc = vi.fn().mockResolvedValue({ data: {}, error: null });

    await pushMutations(db, clientWithRpc(rpc), scopeId);

    expect(rpc).toHaveBeenCalledTimes(MAX_MUTATION_GROUPS_PER_SYNC);
    expect(await db.localMutations.where("scopeId").equals(scopeId).count()).toBe(5);
  });

  it("runs only one immediate sync pass after a large backup restore", async () => {
    const syncPass = vi.fn().mockResolvedValue(undefined);

    await synchronizeRestoredBacklog(syncPass);

    expect(syncPass).toHaveBeenCalledTimes(1);
  });
});

describe("remote timer reconciliation", () => {
  it("removes a local active timer when another device has finished it", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    const eventId = await repository.startBreastFeeding(baby.id, "LEFT", "2026-08-27T09:17:47.156Z");
    const segment = await db.feedingSegments.where("eventId").equals(eventId).first();
    const completedRemoteEvent = {
      id: eventId,
      family_id: scopeId,
      baby_id: baby.id,
      event_type: "FEEDING",
      occurred_at: "2026-08-27T09:17:47.156Z",
      ended_at: "2026-08-27T09:33:42.943Z",
      note: null,
      created_by: "owner-user-id",
      updated_by: "parent-user-id",
      version: 5,
      created_at: "2026-08-27T09:17:47.156Z",
      updated_at: "2026-08-27T09:34:00.000Z",
      client_edited_at: "2026-08-27T09:33:42.943Z",
      deleted_at: null,
      feeding_details: [{
        method: "BREAST",
        milk_type: null,
        offered_ml: null,
        consumed_ml: null,
        amount_known: false,
      }],
      feeding_segments: [{
        id: segment!.id,
        side: "LEFT",
        started_at: segment!.startedAt,
        ended_at: "2026-08-27T09:33:42.943Z",
        sequence: 1,
      }],
      diaper_details: [],
    };

    expect(await applyRemoteEvent(db, scopeId, completedRemoteEvent)).toBe(false);
    expect((await db.appState.get(scopeId))?.activeTimers).toHaveLength(1);

    await db.localMutations.clear();
    expect(await applyRemoteEvent(db, scopeId, completedRemoteEvent)).toBe(true);

    const state = await db.appState.get(scopeId);
    const event = await db.careEvents.get(eventId);
    const segments = await db.feedingSegments.where("eventId").equals(eventId).toArray();
    expect(state?.activeTimers).toEqual([]);
    expect(event?.endedAt).toBe("2026-08-27T09:33:42.943Z");
    expect(event).toMatchObject({ createdBy: "owner-user-id", updatedBy: "parent-user-id" });
    expect(segments.every((item) => item.endedAt !== null)).toBe(true);
  });

  it("applies remote v0.2 details without creating a local mutation", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.clear();
    const eventId = "0198f4f0-1000-7000-8000-000000000001";
    const applied = await applyRemoteEvent(db, scopeId, {
      id: eventId, family_id: scopeId, baby_id: baby.id, event_type: "OBSERVATION",
      occurred_at: "2026-08-28T01:00:00.000Z", ended_at: null, note: "볼",
      created_by: "parent-user-id", updated_by: "parent-user-id",
      version: 1, created_at: "2026-08-28T01:00:00.000Z", updated_at: "2026-08-28T01:00:00.000Z",
      client_edited_at: "2026-08-28T01:00:00.000Z", deleted_at: null,
      feeding_details: [], feeding_segments: [], diaper_details: [], measurement_details: [],
      health_observation_items: [{ id: "0198f4f0-1000-7000-8000-000000000002", code: "RASH", value: "PRESENT" }],
    });
    expect(applied).toBe(true);
    expect(await db.healthObservationItems.where("eventId").equals(eventId).toArray()).toEqual([expect.objectContaining({ code: "RASH", value: "PRESENT" })]);
    expect(await db.careEvents.get(eventId)).toMatchObject({ createdBy: "parent-user-id", updatedBy: "parent-user-id" });
    expect(await db.localMutations.count()).toBe(0);
  });
});
