import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CareRepository } from "./care-repository";
import {
  clearAllFamilyChildPhotoCache,
  clearFamilyChildPhotoCacheForActor,
  clearOtherActorsFamilyChildPhotoCache,
  deleteFamilyChildPhotoCache,
  readFamilyChildPhotoCache,
  reconcileFamilyChildPhotoCache,
  writeFamilyChildPhotoCache,
} from "./child-photo-cache";
import { readDeviceChildPhoto, writeDeviceChildPhoto } from "./child-photo-device";
import { LOCAL_SCOPE_ID, type Baby } from "./domain";
import { collectLocalBackup, restoreLocalBackup } from "./local-backup";
import { BebeStatDatabase } from "./local-db";

const FAMILY_A = "11111111-1111-4111-8111-111111111111";
const FAMILY_B = "22222222-2222-4222-8222-222222222222";
const ACTOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACTOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeBaby(overrides: Partial<Baby> = {}): Baby {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    scopeId: FAMILY_A,
    displayName: "Fixture",
    birthDate: "2026-01-01",
    birthTime: null,
    birthTimezone: "Asia/Tokyo",
    version: 1,
    createdAt: "2026-01-01T09:00:00.000Z",
    updatedAt: "2026-01-01T09:00:00.000Z",
    archivedAt: null,
    ...overrides,
  };
}

function makeJpegBlob(text = "jpeg-fixture") {
  return new Blob([text.padEnd(8, "-")], { type: "image/jpeg" });
}

describe("family child photo cache isolation and cleanup", () => {
  let db: BebeStatDatabase;

  beforeEach(async () => {
    db = new BebeStatDatabase(`family-photo-cache-${crypto.randomUUID()}`);
    await db.open();
  });

  afterEach(async () => {
    db.close();
    await db.delete();
  });

  it("caches and reads a valid family photo as ArrayBuffer without creating localMutations", async () => {
    const baby = makeBaby();
    await db.babies.add(baby);

    const saved = await writeFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, baby.id, "42", makeJpegBlob("photo-v42"));
    expect(saved).toBe(true);

    const raw = await db.familyChildPhotoCache.get([FAMILY_A, baby.id]);
    expect(raw?.bytes).toBeInstanceOf(ArrayBuffer);
    expect(raw?.actorId).toBe(ACTOR_A);
    expect(raw?.generation).toBe("42");

    const loaded = await readFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, baby.id);
    expect(loaded?.revision).toBe("42");
    expect(await loaded?.blob.text()).toBe("photo-v42");
    expect(await db.localMutations.count()).toBe(0);
  });

  it("rejects and deletes cached photo when actorId does not match", async () => {
    const baby = makeBaby();
    await db.babies.add(baby);
    await writeFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, baby.id, "7", makeJpegBlob("actor-a"));

    expect(await readFamilyChildPhotoCache(db, FAMILY_A, ACTOR_B, baby.id)).toBeNull();
    expect(await db.familyChildPhotoCache.get([FAMILY_A, baby.id])).toBeUndefined();
  });

  it("purges family photo cache on logout (CareRepository.purgeScope) without touching other scopes", async () => {
    const babyA = makeBaby({ id: "33333333-3333-4333-8333-333333333331", scopeId: FAMILY_A });
    const babyB = makeBaby({ id: "33333333-3333-4333-8333-333333333332", scopeId: FAMILY_B });
    await db.babies.bulkAdd([babyA, babyB]);
    await db.appState.bulkAdd([
      { scopeId: FAMILY_A, activeBabyId: babyA.id, activeTimers: [], deviceId: "device-1", updatedAt: "2026-01-01T09:00:00.000Z" },
      { scopeId: FAMILY_B, activeBabyId: babyB.id, activeTimers: [], deviceId: "device-1", updatedAt: "2026-01-01T09:00:00.000Z" },
    ]);
    await writeFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, babyA.id, "1", makeJpegBlob("a"));
    await writeFamilyChildPhotoCache(db, FAMILY_B, ACTOR_B, babyB.id, "2", makeJpegBlob("b"));

    await CareRepository.purgeScope(db, FAMILY_A);

    expect(await db.familyChildPhotoCache.get([FAMILY_A, babyA.id])).toBeUndefined();
    expect(await db.familyChildPhotoCache.get([FAMILY_B, babyB.id])).toBeDefined();
  });

  it("clears stale cache rows for adopted babies on CareRepository.adoptLocalScope", async () => {
    const localBaby = makeBaby({ id: "33333333-3333-4333-8333-333333333339", scopeId: LOCAL_SCOPE_ID });
    await db.babies.add(localBaby);
    await db.appState.add({ scopeId: LOCAL_SCOPE_ID, activeBabyId: localBaby.id, activeTimers: [], deviceId: "device-1", updatedAt: "2026-01-01T09:00:00.000Z" });
    await db.familyChildPhotoCache.put({
      scopeId: LOCAL_SCOPE_ID,
      actorId: ACTOR_A,
      babyId: localBaby.id,
      generation: "1",
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      cachedAt: "2026-01-01T09:00:00.000Z",
    });

    await CareRepository.adoptLocalScope(db, FAMILY_A);

    expect(await db.familyChildPhotoCache.count()).toBe(0);
    expect((await db.babies.get(localBaby.id))?.scopeId).toBe(FAMILY_A);
  });

  it("deletes cached family photo in the same transaction on CareRepository.archiveBaby", async () => {
    const baby1 = makeBaby({ id: "33333333-3333-4333-8333-333333333341", scopeId: FAMILY_A });
    const baby2 = makeBaby({ id: "33333333-3333-4333-8333-333333333342", scopeId: FAMILY_A });
    await db.babies.bulkAdd([baby1, baby2]);
    await db.appState.add({ scopeId: FAMILY_A, activeBabyId: baby1.id, activeTimers: [], deviceId: "device-1", updatedAt: "2026-01-01T09:00:00.000Z" });
    await writeFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, baby1.id, "3", makeJpegBlob("one"));
    await writeFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, baby2.id, "4", makeJpegBlob("two"));

    const repo = new CareRepository(db, FAMILY_A);
    await repo.archiveBaby(baby1.id);

    expect(await db.familyChildPhotoCache.get([FAMILY_A, baby1.id])).toBeUndefined();
    expect(await db.familyChildPhotoCache.get([FAMILY_A, baby2.id])).toBeDefined();
  });

  it("excludes familyChildPhotoCache from collectLocalBackup and clears target cache on restoreLocalBackup", async () => {
    const sourceDb = new BebeStatDatabase(`backup-src-${crypto.randomUUID()}`);
    await sourceDb.open();
    try {
      const baby = makeBaby({ scopeId: FAMILY_A });
      await sourceDb.babies.add(baby);
      await sourceDb.appState.add({ scopeId: FAMILY_A, activeBabyId: baby.id, activeTimers: [], deviceId: "device-1", updatedAt: "2026-01-01T09:00:00.000Z" });
      await writeFamilyChildPhotoCache(sourceDb, FAMILY_A, ACTOR_A, baby.id, "9", makeJpegBlob("secret-photo"));

      const backup = await collectLocalBackup(sourceDb);
      expect("familyChildPhotoCache" in backup.tables).toBe(false);
      expect(JSON.stringify(backup)).not.toContain("secret-photo");

      await db.appState.add({ scopeId: FAMILY_B, activeBabyId: null, activeTimers: [], deviceId: "device-1", updatedAt: "2026-01-01T09:00:00.000Z" });
      await db.familyChildPhotoCache.put({
        scopeId: FAMILY_B,
        actorId: ACTOR_B,
        babyId: baby.id,
        generation: "5",
        bytes: new Uint8Array([9, 8, 7, 6]).buffer,
        cachedAt: "2026-01-01T09:00:00.000Z",
      });

      await restoreLocalBackup(db, backup, FAMILY_B, [baby.id]);
      expect(await db.familyChildPhotoCache.where("scopeId").equals(FAMILY_B).count()).toBe(0);
    } finally {
      sourceDb.close();
      await sourceDb.delete();
    }
  });

  it("reconciles missing, archived, wrong-scope, local-scope, and malformed cache rows on startup", async () => {
    const active = makeBaby({ id: "33333333-3333-4333-8333-333333333351", scopeId: FAMILY_A });
    const archived = makeBaby({ id: "33333333-3333-4333-8333-333333333352", scopeId: FAMILY_A, archivedAt: "2026-02-01T00:00:00.000Z" });
    await db.babies.bulkAdd([active, archived]);

    const validBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
    await db.familyChildPhotoCache.bulkPut([
      { scopeId: FAMILY_A, actorId: ACTOR_A, babyId: active.id, generation: "10", bytes: validBytes, cachedAt: "2026-01-01T09:00:00.000Z" },
      { scopeId: FAMILY_A, actorId: ACTOR_A, babyId: archived.id, generation: "10", bytes: validBytes, cachedAt: "2026-01-01T09:00:00.000Z" },
      { scopeId: FAMILY_A, actorId: ACTOR_A, babyId: "missing-baby", generation: "10", bytes: validBytes, cachedAt: "2026-01-01T09:00:00.000Z" },
      { scopeId: FAMILY_B, actorId: ACTOR_A, babyId: active.id, generation: "10", bytes: validBytes, cachedAt: "2026-01-01T09:00:00.000Z" },
      { scopeId: LOCAL_SCOPE_ID, actorId: ACTOR_A, babyId: active.id, generation: "10", bytes: validBytes, cachedAt: "2026-01-01T09:00:00.000Z" },
      { scopeId: FAMILY_A, actorId: ACTOR_A, babyId: "bad-gen", generation: "not-a-number", bytes: validBytes, cachedAt: "2026-01-01T09:00:00.000Z" },
    ]);

    await reconcileFamilyChildPhotoCache(db);

    const remaining = await db.familyChildPhotoCache.toArray();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].scopeId).toBe(FAMILY_A);
    expect(remaining[0].babyId).toBe(active.id);
  });

  it("clears cache rows by actor, other actors, single key, and all rows", async () => {
    const baby1 = makeBaby({ id: "33333333-3333-4333-8333-333333333361", scopeId: FAMILY_A });
    const baby2 = makeBaby({ id: "33333333-3333-4333-8333-333333333362", scopeId: FAMILY_B });
    await db.babies.bulkAdd([baby1, baby2]);
    await writeFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, baby1.id, "1", makeJpegBlob("a"));
    await writeFamilyChildPhotoCache(db, FAMILY_B, ACTOR_B, baby2.id, "2", makeJpegBlob("b"));

    await clearOtherActorsFamilyChildPhotoCache(db, ACTOR_A);
    expect(await db.familyChildPhotoCache.get([FAMILY_A, baby1.id])).toBeDefined();
    expect(await db.familyChildPhotoCache.get([FAMILY_B, baby2.id])).toBeUndefined();

    await writeFamilyChildPhotoCache(db, FAMILY_B, ACTOR_B, baby2.id, "2", makeJpegBlob("b"));
    await clearFamilyChildPhotoCacheForActor(db, ACTOR_A);
    expect(await db.familyChildPhotoCache.get([FAMILY_A, baby1.id])).toBeUndefined();
    expect(await db.familyChildPhotoCache.get([FAMILY_B, baby2.id])).toBeDefined();

    await deleteFamilyChildPhotoCache(db, FAMILY_B, baby2.id);
    expect(await db.familyChildPhotoCache.count()).toBe(0);

    await writeFamilyChildPhotoCache(db, FAMILY_A, ACTOR_A, baby1.id, "3", makeJpegBlob("c"));
    await clearAllFamilyChildPhotoCache(db);
    expect(await db.familyChildPhotoCache.count()).toBe(0);
  });

  it("upgrades forward-only from Dexie v12 to v13 preserving babies, pending mutations, and deviceChildPhotos", async () => {
    const name = `upgrade-v12-v13-${crypto.randomUUID()}`;
    const v12 = new Dexie(name);
    v12.version(12).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
      deviceChildPhotos: "babyId",
    });
    await v12.open();
    const localBaby = makeBaby({ id: "33333333-3333-4333-8333-333333333371", scopeId: LOCAL_SCOPE_ID });
    await v12.table("babies").add(localBaby);
    await v12.table("localMutations").add({
      id: "mut-1",
      scopeId: LOCAL_SCOPE_ID,
      entityId: localBaby.id,
      entityType: "BABY",
      operation: "UPSERT",
      payload: localBaby,
      baseVersion: 1,
      createdAt: "2026-01-01T09:00:00.000Z",
      attempts: 0,
      lastError: null,
    });
    v12.close();

    const upgraded = new BebeStatDatabase(name);
    try {
      await upgraded.open();
      expect(await upgraded.babies.get(localBaby.id)).toBeDefined();
      expect(await upgraded.localMutations.get("mut-1")).toBeDefined();

      const empty = await readDeviceChildPhoto(upgraded, localBaby.id);
      await writeDeviceChildPhoto(upgraded, localBaby.id, empty!.revision, makeJpegBlob("device-kept"), new AbortController().signal);
      expect(await (await readDeviceChildPhoto(upgraded, localBaby.id))?.blob?.text()).toBe("device-kept");
      expect(await upgraded.familyChildPhotoCache.count()).toBe(0);
    } finally {
      upgraded.close();
      await upgraded.delete();
    }
  });
});
