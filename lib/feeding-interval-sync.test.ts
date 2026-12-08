import "fake-indexeddb/auto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CareRepository } from "./care-repository";
import { LOCAL_SCOPE_ID } from "./domain";
import { applyFeedingIntervals } from "./feeding-interval-sync";
import { BebeStatDatabase } from "./local-db";
import { MAX_MUTATION_GROUPS_PER_SYNC, pushMutations, synchronizeScope } from "./remote-sync";

const scope = "feeding-family";
let db: BebeStatDatabase;
let repository: CareRepository;

beforeEach(async () => {
  db = new BebeStatDatabase(`haruwa-feeding-interval-${crypto.randomUUID()}`);
  repository = new CareRepository(db, scope);
  await repository.initialize();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  db.close();
  await db.delete();
});

function client(rpc: ReturnType<typeof vi.fn>) {
  return { rpc } as unknown as SupabaseClient;
}

async function child(displayName = "태하") {
  const baby = await repository.createBaby({ displayName, birthDate: "2026-08-01" });
  await db.localMutations.where("entityId").equals(baby.id).delete();
  return baby;
}

function saved(minutes: number, editedAt: string, editId: string) {
  return { data: { outcome: "SAVED", interval: { minutes, edited_at: editedAt, edit_id: editId } }, error: null };
}

describe("shared feeding interval sync", () => {
  it("keeps different children and milk types apart and merges same-device interval edits", async () => {
    const first = await child();
    const second = await child("둘째");
    await Promise.all([
      repository.saveFeedingIntervals(first.id, { FORMULA: (current) => current + 60 }),
      repository.saveFeedingIntervals(first.id, { FORMULA: (current) => current + 20 }),
      repository.saveFeedingIntervals(first.id, { BREAST_MILK: 165 }),
      repository.saveFeedingIntervals(second.id, { FORMULA: () => 200 }),
    ]);

    const snapshot = await repository.snapshot();
    expect(snapshot.pendingCount).toBe(3);
    expect(snapshot.feedingIntervals).toEqual(expect.arrayContaining([
      expect.objectContaining({ babyId: first.id, kind: "FORMULA", pending: expect.objectContaining({ minutes: 260, initializeOnly: false }) }),
      expect.objectContaining({ babyId: first.id, kind: "BREAST_MILK", pending: expect.objectContaining({ minutes: 165, initializeOnly: true }) }),
      expect.objectContaining({ babyId: second.id, kind: "FORMULA", pending: expect.objectContaining({ minutes: 200 }) }),
    ]));
    await expect(CareRepository.purgeScope(db, scope)).rejects.toThrow("동기화 대기");
  });

  it("keeps pending values through a pull and acknowledges the newer server winner without retrying a stale edit", async () => {
    const baby = await child();
    await repository.saveFeedingIntervals(baby.id, { FORMULA: () => 240 });
    const pending = (await db.feedingIntervals.get([baby.id, "FORMULA"]))!.pending!;
    const server = { kind: "FORMULA", minutes: 270, edited_at: new Date(Date.parse(pending.editedAt) + 1000).toISOString(), edit_id: crypto.randomUUID() };
    await applyFeedingIntervals(db, scope, baby.id, [server]);
    expect((await db.feedingIntervals.get([baby.id, "FORMULA"]))?.pending?.minutes).toBe(240);

    const rpc = vi.fn().mockResolvedValue(saved(server.minutes, server.edited_at, server.edit_id));
    await pushMutations(db, client(rpc), scope, 9);
    expect(rpc).not.toHaveBeenCalled();
    await pushMutations(db, client(rpc), scope);
    await pushMutations(db, client(rpc), scope);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("set_baby_feeding_interval", expect.objectContaining({ p_baby_id: baby.id, p_edit_id: pending.editId, p_minutes: 240 }));
    expect(await db.feedingIntervals.get([baby.id, "FORMULA"])).toMatchObject({ pending: null, saved: { minutes: 270 } });
    await CareRepository.purgeScope(db, scope);
    expect(await db.feedingIntervals.count()).toBe(0);
  });

  it("does not clear a newer local edit when an earlier request finishes", async () => {
    const baby = await child();
    await repository.saveFeedingIntervals(baby.id, { FORMULA: () => 240 });
    const called = Promise.withResolvers<void>();
    const response = Promise.withResolvers<ReturnType<typeof saved>>();
    const rpc = vi.fn(() => { called.resolve(); return response.promise; });
    const sending = pushMutations(db, client(rpc), scope);
    await called.promise;
    const earlier = (await db.feedingIntervals.get([baby.id, "FORMULA"]))!.pending!;
    await repository.saveFeedingIntervals(baby.id, { FORMULA: () => 250 });
    response.resolve(saved(earlier.minutes, earlier.editedAt, earlier.editId));
    await sending;
    expect(await db.feedingIntervals.get([baby.id, "FORMULA"])).toMatchObject({ pending: { minutes: 250 }, saved: null });
  });

  it("finishes invalid edits and settings for remotely archived children without blocking the next pass", async () => {
    const baby = await child();
    await repository.saveFeedingIntervals(baby.id, { FORMULA: () => 240, BREAST_MILK: () => 220 });
    const rpc = vi.fn((_name: string, data: { p_kind: string }) => Promise.resolve({
      data: { outcome: data.p_kind === "FORMULA" ? "INVALID" : "MISSING" }, error: null,
    }));
    await pushMutations(db, client(rpc), scope);
    await pushMutations(db, client(rpc), scope);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(await db.feedingIntervals.get([baby.id, "FORMULA"])).toMatchObject({ pending: null, saveFailed: true });
    expect(await db.feedingIntervals.get([baby.id, "BREAST_MILK"])).toBeUndefined();
    expect((await repository.snapshot()).pendingCount).toBe(0);
  });

  it("retains an offline edit when sync runs before the authenticated session is restored", async () => {
    const baby = await child();
    await repository.saveFeedingIntervals(baby.id, { FORMULA: () => 240 });
    const denied = { code: "42501", message: "permission denied for function set_baby_feeding_interval" };
    const rpc = vi.fn().mockResolvedValue({ data: null, error: denied });
    await expect(pushMutations(db, client(rpc), scope)).rejects.toEqual(denied);
    expect(await db.feedingIntervals.get([baby.id, "FORMULA"])).toMatchObject({ pending: { minutes: 240 } });
  });

  it("counts settings and profile edits against the same bounded sync pass", async () => {
    const baby = await child();
    await repository.saveFeedingIntervals(baby.id, { FORMULA: () => 240 });
    await db.feedingIntervals.where("scopeId").equals(scope).modify((interval) => {
      if (interval.pending) interval.pending.editedAt = "2026-09-01T00:00:00.000Z";
    });
    for (let index = 0; index < MAX_MUTATION_GROUPS_PER_SYNC; index++) {
      await repository.createBaby({ displayName: `아이 ${index}`, birthDate: "2026-08-01" });
    }
    const rpc = vi.fn((name: string) => Promise.resolve(name === "set_baby_feeding_interval"
      ? saved(240, "2026-09-01T00:00:00.000Z", crypto.randomUUID())
      : { data: null, error: null }));
    await pushMutations(db, client(rpc), scope);
    expect(rpc).toHaveBeenCalledTimes(MAX_MUTATION_GROUPS_PER_SYNC);
    expect(rpc).toHaveBeenCalledWith("set_baby_feeding_interval", expect.objectContaining({ p_baby_id: baby.id }));
    expect(await db.localMutations.count()).toBe(1);
  });

  it("retains local-only settings until the ready worker can sync an already-adopted child", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const local = new CareRepository(db, LOCAL_SCOPE_ID);
    await local.initialize();
    const baby = await local.createBaby({ displayName: "로컬 아이", birthDate: "2026-08-01" });
    await local.saveFeedingIntervals(baby.id, { BREAST_MILK: 165 });
    await db.babies.update(baby.id, { scopeId: scope });
    await expect(CareRepository.purgeScope(db, scope)).rejects.toThrow("동기화 대기");
    const query = { eq: () => query, order: (column: string) => column === "id" ? Promise.resolve({ data: [], error: null }) : query };
    const rpc = vi.fn((name: string) => Promise.resolve(name === "set_baby_feeding_interval"
      ? saved(165, baby.createdAt, crypto.randomUUID())
      : { data: null, error: null }));
    await synchronizeScope(db, { from: () => ({ select: () => query }), rpc } as unknown as SupabaseClient, scope);
    expect(rpc).toHaveBeenCalledWith("set_baby_feeding_interval", expect.objectContaining({ p_baby_id: baby.id, p_minutes: 165, p_initialize_only: true }));
    expect(await db.feedingIntervals.get([baby.id, "BREAST_MILK"])).toMatchObject({ scopeId: scope, saved: { minutes: 165 }, pending: null });
    await CareRepository.purgeScope(db, scope);
  });

  it("does not re-create cached settings when a pull completes after logout", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const baby = await child();
    const called = Promise.withResolvers<void>();
    const response = Promise.withResolvers<{ data: Record<string, unknown>[]; error: null }>();
    const query = {
      eq: () => query,
      order: (column: string) => {
        if (column !== "id") return query;
        called.resolve();
        return response.promise;
      },
    };
    const remote = {
      from: () => ({ select: () => query }),
      rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    } as unknown as SupabaseClient;
    const inFlight = synchronizeScope(db, remote, scope);
    await Promise.race([called.promise, inFlight.then(() => { throw new Error("Expected a pending pull"); })]);
    await CareRepository.purgeScope(db, scope);
    response.resolve({ data: [{
      id: baby.id, family_id: scope, display_name: baby.displayName, birth_date: baby.birthDate, version: 1,
      baby_feeding_intervals: [{ kind: "FORMULA", minutes: 230, edited_at: baby.createdAt, edit_id: crypto.randomUUID() }],
    }], error: null });
    await inFlight;
    expect(await db.feedingIntervals.count()).toBe(0);
    expect(await db.babies.count()).toBe(0);
  });
});
