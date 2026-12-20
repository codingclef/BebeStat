import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CareRepository } from "./care-repository";
import { readDeviceChildPhoto, reconcileDeviceChildPhotos, writeDeviceChildPhoto } from "./child-photo-device";
import { LOCAL_SCOPE_ID, type Baby } from "./domain";
import { BebeStatDatabase } from "./local-db";

const child: Baby = {
  id: "test-photo-child",
  scopeId: LOCAL_SCOPE_ID,
  displayName: "Fixture",
  birthDate: "2026-01-01",
  birthTime: null,
  birthTimezone: "Asia/Tokyo",
  version: 1,
  createdAt: "2026-01-01T09:00:00Z",
  updatedAt: "2026-01-01T09:00:00Z",
  archivedAt: null,
};

describe("device child photo", () => {
  let db: BebeStatDatabase;
  beforeEach(async () => {
    db = new BebeStatDatabase(`child-photo-${crypto.randomUUID()}`);
    await db.open();
    await db.babies.add(child);
  });
  afterEach(async () => {
    db.close();
    await db.delete();
  });

  async function savePhoto() {
    const empty = await readDeviceChildPhoto(db, child.id);
    const blob = new Blob(["fixture"], { type: "image/jpeg" });
    const photo = await writeDeviceChildPhoto(db, child.id, empty!.revision, blob, new AbortController().signal);
    return { empty: empty!, photo };
  }

  it("keeps an empty revision to reject an editor after an intervening add and remove", async () => {
    const { empty, photo } = await savePhoto();
    const fromStorage = await readDeviceChildPhoto(db, child.id);
    expect(await fromStorage?.blob?.text()).toBe("fixture");
    expect((await db.deviceChildPhotos.get(child.id))?.bytes).toBeInstanceOf(ArrayBuffer);
    const deleted = await writeDeviceChildPhoto(db, child.id, photo.revision, null, new AbortController().signal);
    expect(deleted.blob).toBeNull();
    expect(deleted.revision).not.toBe(empty.revision);
    await expect(writeDeviceChildPhoto(db, child.id, empty.revision, photo.blob, new AbortController().signal))
      .rejects.toThrow("PHOTO_CONFLICT");
    expect(await db.localMutations.count()).toBe(0);
  });

  it("fences an older schema writer and removes a photo after an older app archives the child", async () => {
    const { photo } = await savePhoto();
    const previous = new Dexie(db.name);
    previous.version(11).stores({ babies: "id, scopeId, birthDate, updatedAt, archivedAt" });
    await previous.open();
    try {
      const archivedAt = "2026-04-01T09:00:00Z";
      await previous.table("babies").put({ ...child, archivedAt, updatedAt: archivedAt, version: 2 });
      expect(await readDeviceChildPhoto(db, child.id)).toBeNull();
      await expect(writeDeviceChildPhoto(db, child.id, photo.revision, photo.blob, new AbortController().signal))
        .rejects.toThrow("PHOTO_CONFLICT");
      await reconcileDeviceChildPhotos(db);
      expect(await db.deviceChildPhotos.get(child.id)).toBeUndefined();
    } finally {
      previous.close();
    }
  });

  it("removes the local photo within the same adoption transaction", async () => {
    await savePhoto();
    const repository = new CareRepository(db, LOCAL_SCOPE_ID);
    await repository.initialize();
    await CareRepository.adoptLocalScope(db, "test-photo-family");
    expect((await db.babies.get(child.id))?.scopeId).toBe("test-photo-family");
    expect(await db.deviceChildPhotos.get(child.id)).toBeUndefined();
    expect(await readDeviceChildPhoto(db, child.id)).toBeNull();
  });
});
