import { CHILD_PHOTO_BYTES } from "./child-photo";
import { LOCAL_SCOPE_ID, type Baby } from "./domain";
import type { BebeStatDatabase } from "./local-db";

export type FamilyChildPhotoCache = {
  scopeId: string;
  actorId: string;
  babyId: string;
  generation: string;
  bytes: ArrayBuffer;
  cachedAt: string;
};

const generationPattern = /^\d{1,19}$/;

function isValidScope(scopeId: string) {
  return Boolean(scopeId) && scopeId !== LOCAL_SCOPE_ID;
}

function isValidGeneration(generation: unknown): generation is string {
  return typeof generation === "string" && generationPattern.test(generation);
}

function isValidBytes(bytes: unknown): bytes is ArrayBuffer {
  return bytes instanceof ArrayBuffer && bytes.byteLength >= 4 && bytes.byteLength <= CHILD_PHOTO_BYTES;
}

function isActiveFamilyBaby(baby: Baby | undefined, scopeId: string) {
  return Boolean(baby && baby.scopeId === scopeId && !baby.archivedAt);
}

export async function readFamilyChildPhotoCache(
  db: BebeStatDatabase,
  scopeId: string,
  actorId: string,
  babyId: string,
): Promise<{ blob: Blob; revision: string } | null> {
  if (!isValidScope(scopeId) || !actorId || !babyId) return null;
  return db.transaction("rw", [db.babies, db.familyChildPhotoCache], async () => {
    const [baby, row] = await Promise.all([
      db.babies.get(babyId),
      db.familyChildPhotoCache.get([scopeId, babyId]),
    ]);
    if (!row) return null;
    if (
      !isActiveFamilyBaby(baby, scopeId) ||
      row.actorId !== actorId ||
      !isValidGeneration(row.generation) ||
      !isValidBytes(row.bytes)
    ) {
      await db.familyChildPhotoCache.delete([scopeId, babyId]);
      return null;
    }
    return {
      blob: new Blob([row.bytes], { type: "image/jpeg" }),
      revision: row.generation,
    };
  });
}

export async function writeFamilyChildPhotoCache(
  db: BebeStatDatabase,
  scopeId: string,
  actorId: string,
  babyId: string,
  generation: string,
  blob: Blob,
  signal?: AbortSignal,
): Promise<boolean> {
  if (
    !isValidScope(scopeId) ||
    !actorId ||
    !babyId ||
    !isValidGeneration(generation) ||
    blob.type !== "image/jpeg" ||
    blob.size < 4 ||
    blob.size > CHILD_PHOTO_BYTES
  ) {
    return false;
  }
  if (signal?.aborted) return false;
  // WebKit may reject Blob storage in IndexedDB and async conversion inside a
  // Dexie transaction can auto-commit it. Read bytes before opening the tx.
  const bytes = await blob.arrayBuffer();
  if (signal?.aborted || !isValidBytes(bytes)) return false;

  return db.transaction("rw", [db.babies, db.familyChildPhotoCache], async () => {
    if (signal?.aborted) return false;
    const baby = await db.babies.get(babyId);
    if (!isActiveFamilyBaby(baby, scopeId)) return false;
    await db.familyChildPhotoCache.put({
      scopeId,
      actorId,
      babyId,
      generation,
      bytes,
      cachedAt: new Date().toISOString(),
    });
    return true;
  });
}

export async function deleteFamilyChildPhotoCache(db: BebeStatDatabase, scopeId: string, babyId: string) {
  if (!scopeId || !babyId) return;
  await db.familyChildPhotoCache.delete([scopeId, babyId]);
}

export async function clearFamilyChildPhotoCacheForActor(db: BebeStatDatabase, actorId: string) {
  if (!actorId) return;
  await db.transaction("rw", db.familyChildPhotoCache, async () => {
    const rows = await db.familyChildPhotoCache.toArray();
    const keys = rows.filter((row) => row.actorId === actorId).map<[string, string]>((row) => [row.scopeId, row.babyId]);
    if (keys.length > 0) await db.familyChildPhotoCache.bulkDelete(keys);
  });
}

export async function clearOtherActorsFamilyChildPhotoCache(db: BebeStatDatabase, activeActorId: string) {
  if (!activeActorId) return;
  await db.transaction("rw", db.familyChildPhotoCache, async () => {
    const rows = await db.familyChildPhotoCache.toArray();
    const keys = rows.filter((row) => row.actorId !== activeActorId).map<[string, string]>((row) => [row.scopeId, row.babyId]);
    if (keys.length > 0) await db.familyChildPhotoCache.bulkDelete(keys);
  });
}

export async function clearAllFamilyChildPhotoCache(db: BebeStatDatabase) {
  await db.familyChildPhotoCache.clear();
}

export function reconcileFamilyChildPhotoCache(db: BebeStatDatabase) {
  return db.transaction("rw", [db.babies, db.familyChildPhotoCache], async () => {
    const rows = await db.familyChildPhotoCache.toArray();
    if (rows.length === 0) return;
    const babies = await db.babies.bulkGet(rows.map(({ babyId }) => babyId));
    const staleKeys: [string, string][] = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const baby = babies[index];
      if (
        !isValidScope(row.scopeId) ||
        !row.actorId ||
        !isValidGeneration(row.generation) ||
        !isValidBytes(row.bytes) ||
        !isActiveFamilyBaby(baby, row.scopeId)
      ) {
        staleKeys.push([row.scopeId, row.babyId]);
      }
    }
    if (staleKeys.length > 0) await db.familyChildPhotoCache.bulkDelete(staleKeys);
  });
}
