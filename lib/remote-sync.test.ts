import "fake-indexeddb/auto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CareRepository } from "./care-repository";
import { HaruwaDatabase } from "./local-db";
import { pushMutations } from "./remote-sync";

const scopeId = "local-family";
let db: HaruwaDatabase;
let repository: CareRepository;

beforeEach(async () => {
  db = new HaruwaDatabase(`haruwa-sync-test-${crypto.randomUUID()}`);
  repository = new CareRepository(db, scopeId);
  await repository.initialize();
});

afterEach(async () => {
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

  it("folds later local edits into an unresolved conflict without another RPC", async () => {
    const { baby, eventId } = await pendingBottle();
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "VERSION_CONFLICT" } });
    const client = clientWithRpc(rpc);
    await pushMutations(db, client, scopeId);

    await repository.updateEvent({ eventId, babyId: baby.id, occurredAt: "2026-08-26T00:10:00.000Z", note: "수정" });
    await pushMutations(db, client, scopeId);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await db.localMutations.where("entityId").equals(eventId).count()).toBe(0);
    const conflict = await db.localConflicts.where("entityId").equals(eventId).first();
    expect(conflict?.localPayload).toMatchObject({ event: { version: 2, note: "수정" } });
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
});
