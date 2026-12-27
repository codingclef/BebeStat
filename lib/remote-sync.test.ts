import "fake-indexeddb/auto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CareRepository } from "./care-repository";
import { writeFamilyChildPhotoCache } from "./child-photo-cache";
import { BebeStatDatabase } from "./local-db";
import { applyRemoteEvent, automaticSyncBackoffMs, AUTOMATIC_SYNC_INTERVAL_MS, MAX_MUTATION_GROUPS_PER_SYNC, pushMutations, releaseQuarantinedConflicts, synchronizeRestoredBacklog, synchronizeScope } from "./remote-sync";

const scopeId = "local-family";
let db: BebeStatDatabase;
let repository: CareRepository;

beforeEach(async () => {
  db = new BebeStatDatabase(`haruwa-sync-test-${crypto.randomUUID()}`);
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

  it("sends independent sleep category edits, coalesces local timing edits and omits category on ordinary finish", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.where("entityType").equals("BABY").delete();
    const start = "2026-08-28T10:30:22.000Z";
    const eventId = await repository.startSleep(baby.id, start);
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const push = () => pushMutations(db, clientWithRpc(rpc), scopeId);

    await repository.setSleepKind(eventId, "NIGHT");
    await push();
    expect(rpc).toHaveBeenLastCalledWith("sync_care_sleep_event", expect.objectContaining({
      p_payload: expect.objectContaining({ event: expect.objectContaining({ occurredAt: start, endedAt: null }), sleepKindEdit: expect.objectContaining({ kind: "NIGHT", only: false }) }),
    }));

    const end = "2026-08-28T21:30:28.000Z";
    await repository.finishSleep(eventId, end);
    await push();
    const [finishRpc, { p_payload: finishPayload }] = rpc.mock.lastCall!;
    expect(finishRpc).toBe("sync_care_event_v2");
    expect(finishPayload.event).not.toHaveProperty("sleepKind");
    expect(finishPayload).not.toHaveProperty("sleepKindEdit");

    await repository.setSleepKind(eventId, null);
    expect(await db.careEvents.get(eventId)).toMatchObject({ occurredAt: start, endedAt: end, updatedAt: end, sleepKind: null });
    await push();
    expect(rpc).toHaveBeenLastCalledWith("sync_care_sleep_event", expect.objectContaining({
      p_payload: expect.objectContaining({ sleepKindEdit: expect.objectContaining({ kind: null, only: true }) }),
    }));
  });

  it("does not discard sleep classification when a remote pull races a local write", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    const at = "2026-08-28T14:00:00.000Z";
    const eventId = await repository.startSleep(baby.id, at);
    await db.localMutations.clear();
    const remote = { id: eventId, baby_id: baby.id, event_type: "SLEEP", occurred_at: at, ended_at: null, version: 2, created_at: at, updated_at: at,
      sleep_kind: "NAP", sleep_kind_edited_at: at, sleep_kind_edit_id: crypto.randomUUID() };
    // Hold the local write open while the pull tries to enter its transaction.
    const write = db.transaction("rw", [db.careEvents, db.localMutations, db.syncStates], async () => {
      await repository.setSleepKind(eventId, "NIGHT");
    });
    const pull = applyRemoteEvent(db, scopeId, remote);
    await write;
    expect(await pull).toBe(false);
    expect(await db.careEvents.get(eventId)).toMatchObject({ sleepKind: "NIGHT" });
    await db.localMutations.clear();
    expect(await applyRemoteEvent(db, scopeId, remote)).toBe(true);
    expect(await db.careEvents.get(eventId)).toMatchObject({ sleepKind: "NAP", sleepKindEditedAt: at });
    expect(await db.localMutations.count()).toBe(0);
  });

  it("can push the tombstone of a record with invalid local sleep metadata", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.clear();
    const eventId = await repository.startSleep(baby.id, "2026-08-28T10:00:00.000Z");
    await db.careEvents.update(eventId, { sleepKind: "invalid" as never });
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await pushMutations(db, clientWithRpc(rpc), scopeId);
    expect(rpc).not.toHaveBeenCalled();

    await repository.deleteEvent(eventId);
    await pushMutations(db, clientWithRpc(rpc), scopeId);
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, { p_payload: payload }] = rpc.mock.lastCall!;
    expect(name).toBe("sync_care_event_v2");
    expect(payload.event.deletedAt).toEqual(expect.any(String));
    expect(payload.event).not.toHaveProperty("sleepKind");
    expect(await db.localMutations.count()).toBe(0);
  });

  it("keeps an isolated category action narrow on the one permitted legacy conflict recovery", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    const at = "2026-08-28T10:00:00.000Z";
    const eventId = await repository.startSleep(baby.id, at);
    await db.localMutations.clear();
    await repository.setSleepKind(eventId, "NIGHT");
    const rpc = vi.fn().mockResolvedValue({ error: { code: "40001", message: "VERSION_CONFLICT" } });
    const push = () => pushMutations(db, clientWithRpc(rpc), scopeId);
    await push();
    expect(await applyRemoteEvent(db, scopeId, {
      id: eventId, baby_id: baby.id, event_type: "SLEEP", occurred_at: at, ended_at: null,
      version: 1, created_at: at, updated_at: at, sleep_kind: null, sleep_kind_edit_id: null, sleep_kind_edited_at: null,
    })).toBe(true);
    expect(await db.careEvents.get(eventId)).not.toHaveProperty("sleepKind");
    await releaseQuarantinedConflicts(db, scopeId);
    await push();
    await releaseQuarantinedConflicts(db, scopeId);
    await push();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith("sync_care_sleep_event", expect.objectContaining({
      p_payload: expect.objectContaining({ sleepKindEdit: expect.objectContaining({ kind: "NIGHT", only: true }) }),
    }));
    expect(rpc.mock.calls[1][1].p_payload.sleepKindEdit).toEqual(rpc.mock.calls[0][1].p_payload.sleepKindEdit);
    expect(await db.localMutations.count()).toBe(0);
  });

  it("enqueues an explicit revision clear even when the local category is already unset", async () => {
    const baby = await repository.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    const eventId = await repository.startSleep(baby.id, "2026-08-28T10:00:00.000Z");
    await db.localMutations.clear();
    await repository.setSleepKind(eventId, null);
    expect(await db.localMutations.count()).toBe(0);
    await repository.setSleepKind(eventId, null, true);
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await pushMutations(db, clientWithRpc(rpc), scopeId);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("sync_care_sleep_event", expect.objectContaining({
      p_payload: expect.objectContaining({ sleepKindEdit: expect.objectContaining({ kind: null, only: true }) }),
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

  it("does not retry a conflicting preset and accepts a later repair after the server row is refreshed", async () => {
    const { id: babyId } = await repository.createBaby({ displayName: "하루", birthDate: "2025-01-01" });
    await db.localMutations.where("entityType").equals("BABY").delete();
    const preset = await repository.saveSupplementPreset(babyId, "First name");
    await repository.saveSupplementPreset(babyId, "Second name", preset.id);
    await repository.saveSupplementPreset(babyId, "Duplicate name", preset.id);
    const eventId = await repository.recordExtra(babyId, new Date().toISOString(), { kind: "GROWTH", heightMm: 625, weightG: null });
    const rpc = vi.fn(async (_name, input) => ({
      error: input.p_preset?.name === "Duplicate name" ? { code: "23505", message: "SUPPLEMENT_NAME_TAKEN" } : null,
    }));
    const client = clientWithRpc(rpc);
    await pushMutations(db, client, scopeId);
    expect(rpc.mock.calls.map(([name]) => name).sort()).toEqual(["sync_extra_care_event", "sync_supplement_preset"]);
    expect(await db.extraMutations.where("entityId").equals(eventId).count()).toBe(0);
    await pushMutations(db, client, scopeId);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect((await repository.snapshot()).blockedPresetIds).toEqual([preset.id]);
    await db.supplementPresets.put({ ...preset, name: "Server name" });
    expect((await repository.snapshot()).supplementPresets?.find((row) => row.id === preset.id)?.name).toBe("Duplicate name");
    await repository.saveSupplementPreset(babyId, "Repaired name", preset.id);
    await pushMutations(db, client, scopeId);
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc).toHaveBeenLastCalledWith("sync_supplement_preset", {
      p_preset: expect.objectContaining({ name: "Repaired name" }), p_edit_id: expect.any(String),
    });
    expect(await db.extraMutations.count()).toBe(0);
  });

  it("clears rejected preset drafts when the child is archived", async () => {
    const { id: babyId } = await repository.createBaby({ displayName: "하루", birthDate: "2025-01-01" });
    await repository.createBaby({ displayName: "이틀", birthDate: "2025-01-01" });
    await db.localMutations.clear();
    await repository.saveSupplementPreset(babyId, "Duplicate name");
    const rpc = vi.fn().mockResolvedValue({ error: { code: "23505", message: "SUPPLEMENT_NAME_TAKEN" } });
    await pushMutations(db, clientWithRpc(rpc), scopeId);
    expect(await db.extraMutations.count()).toBe(1);
    await repository.archiveBaby(babyId);
    expect(await db.extraMutations.count()).toBe(0);
  });

  it("keeps a rejected care draft for repair while advancing past its remote winner", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const baby = await repository.createBaby({ displayName: "하루", birthDate: "2025-01-01" });
    const at = new Date(Date.now() - 60_000).toISOString();
    const eventId = await repository.recordExtra(baby.id, at, { kind: "GROWTH", heightMm: 625, weightG: null });
    await db.localMutations.clear();
    await db.extraMutations.clear();
    await repository.updateEvent({
      eventId, babyId: baby.id, occurredAt: at, note: null,
      extra: { kind: "GROWTH", heightMm: 642, weightG: null },
    });
    const otherId = crypto.randomUUID();
    const remote = {
      id: eventId, baby_id: baby.id, event_type: "GROWTH", occurred_at: at, created_at: at, updated_at: at,
      version: 2, extra: { kind: "GROWTH", heightMm: 650, weightG: null },
    };
    const rpc = vi.fn(async (name) => {
      if (name === "bebestat_server_time") return { data: at, error: null };
      if (name === "sync_extra_care_event") return { error: { code: "23514", message: "EXTRA_RECORD_INVALID" } };
      return { data: { legacy: [], extras: [
        { kind: "event", sequence: "1", row: remote },
        { kind: "event", sequence: "2", row: { ...remote, id: otherId } },
      ] }, error: null };
    });
    const from = () => ({ select: () => ({ eq: () => ({ order: () => ({
      order: async () => ({ data: [{ id: baby.id, family_id: scopeId, display_name: baby.displayName,
        birth_date: baby.birthDate, created_at: at, updated_at: at, version: 1 }], error: null }),
    }) }) }) });
    await synchronizeScope(db, { rpc, from } as unknown as SupabaseClient, scopeId);
    expect((await db.syncStates.get(scopeId))?.extraPulledSequenceV2).toBe("2");
    expect((await db.extraCareEvents.get(eventId))?.extra).toMatchObject({ heightMm: 650 });
    expect(await db.extraCareEvents.get(otherId)).toBeDefined();
    expect((await repository.snapshot()).events.find((event) => event.id === eventId)?.extra).toMatchObject({ heightMm: 642 });
    expect((await repository.timelineSnapshot(baby.id, Date.parse(at) - 1, null)).events.find((event) => event.id === eventId)?.extra)
      .toMatchObject({ heightMm: 642 });
  });

  it("keeps food writes on the v9 queue and starts the widened pull before the v8 cursor", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const baby = await repository.createBaby({ displayName: "하루", birthDate: "2025-01-01" });
    const at = new Date(Date.now() - 60_000).toISOString();
    const preset = await repository.saveSupplementPreset(baby.id, "쌀미음", undefined, false, true);
    const localId = await repository.recordExtra(baby.id, at, { kind: "SOLID_FOOD", name: preset.name }, preset.id, "한 숟가락");
    await db.localMutations.clear();
    const remoteId = crypto.randomUUID();
    const row = { id: remoteId, baby_id: baby.id, event_type: "SOLID_FOOD", occurred_at: at, created_at: at, updated_at: at,
      note: "두 숟가락", version: 1, extra: { kind: "SOLID_FOOD", name: preset.name } };
    await db.syncStates.put({ scopeId, status: "IDLE", lastPulledUpdatedAt: null, lastPulledId: null, extraPulledSequence: "999",
      lastSuccessfulSyncAt: null, lastAttemptedAt: null, lastError: null, consecutiveFailures: 0, nextAutomaticSyncAt: null });
    const rpc = vi.fn(async (name) => {
      if (name === "bebestat_server_time") return { data: at, error: null };
      if (name === "pull_bebestat_records_v2") return { data: { legacy: [], extras: [{ kind: "event", sequence: "1", row }] }, error: null };
      return { data: null, error: null };
    });
    await pushMutations(db, clientWithRpc(rpc), scopeId, 8);
    expect(rpc).not.toHaveBeenCalled();
    expect(await db.solidFoodMutations.count()).toBe(2);

    const from = () => ({ select: () => ({ eq: () => ({ order: () => ({
      order: async () => ({ data: [{ id: baby.id, family_id: scopeId, display_name: baby.displayName,
        birth_date: baby.birthDate, created_at: at, updated_at: at, version: 1 }], error: null }),
    }) }) }) });
    await synchronizeScope(db, { rpc, from } as unknown as SupabaseClient, scopeId);
    expect(rpc).toHaveBeenCalledWith("sync_extra_care_event_v2", expect.objectContaining({
      p_payload: expect.objectContaining({ event: expect.objectContaining({ id: localId, note: "한 숟가락" }) }),
    }));
    expect(rpc).toHaveBeenCalledWith("pull_bebestat_records_v2", expect.objectContaining({ p_extra_sequence: "0" }));
    expect(await db.syncStates.get(scopeId)).toMatchObject({ extraPulledSequenceV2: "1", extraPulledSequence: "999" });
    expect(await db.solidFoodEvents.get(remoteId)).toMatchObject({ note: "두 숟가락" });
    expect(await db.solidFoodMutations.count()).toBe(0);
  });

  it("sends deletions from old malformed drafts without blocking the next extra record", async () => {
    const baby = await repository.createBaby({ displayName: "하루", birthDate: "2025-01-01" });
    const at = new Date(Date.now() - 60_000).toISOString();
    const preset = await repository.saveSupplementPreset(baby.id, "비타민");
    const deleted = await repository.recordExtra(baby.id, at, { kind: "SUPPLEMENT", name: preset.name }, preset.id);
    await db.localMutations.clear();
    await db.extraMutations.clear();
    await db.extraCareEvents.update(deleted, { extra: { kind: "SUPPLEMENT", name: "비타민\u0000" }, note: "\uD800" });
    await repository.deleteEvent(deleted);
    await db.extraMutations.where("entityId").equals(deleted).modify({ createdAt: at });
    const next = await repository.recordExtra(baby.id, at, { kind: "GROWTH", heightMm: 680, weightG: null });
    const rpc = vi.fn(async (_name, { p_payload }) => {
      if (/\\u0000|\\ud800/i.test(JSON.stringify(p_payload.event))) throw new Error("JSONB cannot parse this text");
      return { data: null, error: null };
    });

    await pushMutations(db, clientWithRpc(rpc), scopeId);
    expect(rpc.mock.calls.map(([, args]) => args.p_payload.event.id)).toEqual([deleted, next]);
    expect(rpc.mock.calls[0][1].p_payload.event).toMatchObject({ deletedAt: expect.any(String), extra: undefined, note: null });
    expect(await db.extraMutations.count()).toBe(0);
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

  it("deletes cached family child photo when remote pull archives a baby", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const familyScope = "11111111-1111-4111-8111-111111111111";
    const familyRepo = new CareRepository(db, familyScope);
    await familyRepo.initialize();
    const baby = await familyRepo.createBaby({ displayName: "태하", birthDate: "2026-08-20", birthTime: null });
    await db.localMutations.where("scopeId").equals(familyScope).delete();

    await writeFamilyChildPhotoCache(
      db,
      familyScope,
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      baby.id,
      "7",
      new Blob(["remote-archive"], { type: "image/jpeg" }),
    );
    expect(await db.familyChildPhotoCache.get([familyScope, baby.id])).toBeDefined();

    const archivedAt = "2026-08-29T00:00:00.000Z";
    const remoteBabyRow = {
      id: baby.id,
      family_id: familyScope,
      display_name: baby.displayName,
      birth_date: baby.birthDate,
      birth_time: baby.birthTime,
      birth_timezone: baby.birthTimezone,
      version: baby.version + 1,
      created_at: baby.createdAt,
      updated_at: archivedAt,
      archived_at: archivedAt,
    };
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            order: async () => ({ data: [remoteBabyRow], error: null }),
          }),
        }),
      }),
    }));
    const rpc = vi.fn(async (name: string) => {
      if (name === "bebestat_health") return { data: { server_time: archivedAt }, error: null };
      return { data: { legacy: [], extras: [] }, error: null };
    });

    await synchronizeScope(db, { from, rpc } as unknown as SupabaseClient, familyScope);

    expect((await db.babies.get(baby.id))?.archivedAt).toBe(archivedAt);
    expect(await db.familyChildPhotoCache.get([familyScope, baby.id])).toBeUndefined();
    expect(await db.localMutations.where("scopeId").equals(familyScope).count()).toBe(0);
  });

  it("syncs baby.sex while omitting undefined/invalid sex on push and mapping pulled sex", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const familyScope = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const familyRepo = new CareRepository(db, familyScope);
    await familyRepo.initialize();
    const baby = await familyRepo.createBaby({ displayName: "태하", birthDate: "2026-08-21", birthTime: null, sex: "MALE" });

    // Simulate a legacy pre-upgrade local row without the sex property
    const legacyBaby = await familyRepo.createBaby({ displayName: "아기 2", birthDate: "2026-08-22", birthTime: null });
    const rawLegacy = await db.babies.get(legacyBaby.id);
    if (rawLegacy) {
      const withoutSex = { ...rawLegacy };
      delete withoutSex.sex;
      await db.babies.put(withoutSex);
    }

    const pushedPayloads: Array<Record<string, unknown>> = [];
    const pulledAt = new Date(Date.now() + 1_000).toISOString();
    const remoteBabyRow = {
      id: baby.id,
      family_id: familyScope,
      display_name: baby.displayName,
      birth_date: baby.birthDate,
      birth_time: baby.birthTime,
      birth_timezone: baby.birthTimezone,
      sex: "FEMALE",
      version: baby.version + 1,
      created_at: baby.createdAt,
      updated_at: pulledAt,
      archived_at: null,
    };
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            order: async () => ({ data: [remoteBabyRow], error: null }),
          }),
        }),
      }),
    }));
    const rpc = vi.fn(async (name: string, params?: Record<string, unknown>) => {
      if (name === "sync_baby" && params?.p_baby) {
        pushedPayloads.push(params.p_baby as Record<string, unknown>);
        return { data: { _syncOutcome: "APPLIED" }, error: null };
      }
      if (name === "bebestat_health") return { data: { server_time: "2026-08-29T00:00:00.000Z" }, error: null };
      return { data: { legacy: [], extras: [] }, error: null };
    });
    const client = { from, rpc } as unknown as SupabaseClient;

    await pushMutations(db, client, familyScope);

    const malePush = pushedPayloads.find((item) => item.id === baby.id);
    const legacyPush = pushedPayloads.find((item) => item.id === legacyBaby.id);
    expect(malePush?.sex).toBe("MALE");
    expect(legacyPush && Object.prototype.hasOwnProperty.call(legacyPush, "sex")).toBe(false);

    await synchronizeScope(db, client, familyScope);
    expect((await db.babies.get(baby.id))?.sex).toBe("FEMALE");
  });
});
