import { CHILD_PHOTO_BYTES } from "./child-photo";
import { LOCAL_SCOPE_ID, type Baby } from "./domain";
import type { BebeStatDatabase } from "./local-db";

export type DeviceChildPhoto = {
  babyId: string;
  fingerprint: string;
  revision: string;
  bytes: ArrayBuffer | null;
};

function fingerprint(baby: Baby | undefined) {
  if (baby?.scopeId !== LOCAL_SCOPE_ID || baby.archivedAt) return null;
  return JSON.stringify([baby.id, baby.createdAt, baby.updatedAt, baby.version]);
}

async function deviceSnapshot(db: BebeStatDatabase, babyId: string) {
  const identity = fingerprint(await db.babies.get(babyId));
  if (!identity) return null;
  const photo = await db.deviceChildPhotos.get(babyId);
  return photo?.fingerprint === identity
    ? photo
    : { babyId, fingerprint: identity, revision: identity, bytes: null };
}

export async function readDeviceChildPhoto(db: BebeStatDatabase, babyId: string) {
  const current = await db.transaction("r", db.babies, db.deviceChildPhotos, () => deviceSnapshot(db, babyId));
  if (!current) return null;
  const bytes = current.bytes;
  const blob = bytes instanceof ArrayBuffer && bytes.byteLength >= 4 && bytes.byteLength <= CHILD_PHOTO_BYTES
    ? new Blob([bytes], { type: "image/jpeg" })
    : null;
  return { revision: current.revision, blob };
}

export async function writeDeviceChildPhoto(
  db: BebeStatDatabase,
  babyId: string,
  expectedRevision: string,
  blob: Blob | null,
  signal: AbortSignal,
) {
  // WebKit may reject canvas-generated Blob objects in IndexedDB. Read the
  // bytes before the transaction so conversion cannot auto-commit it.
  const bytes = blob ? await blob.arrayBuffer() : null;
  return db.transaction("rw", db.babies, db.deviceChildPhotos, async () => {
    signal.throwIfAborted();
    const current = await deviceSnapshot(db, babyId);
    if (!current || current.revision !== expectedRevision) throw new Error("PHOTO_CONFLICT");

    // A removed photo leaves a revision so an editor opened before another
    // tab added and removed a photo cannot save against the resulting empty slot.
    const revision = crypto.randomUUID();
    await db.deviceChildPhotos.put({ ...current, revision, bytes });
    signal.throwIfAborted();
    return { revision, blob };
  });
}

export function reconcileDeviceChildPhotos(db: BebeStatDatabase) {
  return db.transaction("rw", db.babies, db.deviceChildPhotos, async () => {
    const photos = await db.deviceChildPhotos.toArray();
    const babies = await db.babies.bulkGet(photos.map(({ babyId }) => babyId));
    await db.deviceChildPhotos.bulkDelete(photos.flatMap((photo, index) =>
      fingerprint(babies[index]) === photo.fingerprint ? [] : [photo.babyId],
    ));
  });
}
