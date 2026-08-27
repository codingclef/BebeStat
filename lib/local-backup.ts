import type {
  Baby,
  CareEvent,
  DiaperDetail,
  FeedingDetail,
  FeedingSegment,
  LocalAppState,
  LocalConflict,
  LocalMutation,
  LocalSyncState,
} from "./domain";
import { createUuidV7 } from "./domain";
import type { HaruwaDatabase } from "./local-db";

const BACKUP_FORMAT = "HARUWA_LOCAL_BACKUP";
const ENCRYPTED_BACKUP_FORMAT = "HARUWA_ENCRYPTED_BACKUP";
const BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 250_000;

export type LocalBackupPayload = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  database: {
    name: string;
    schemaVersion: number;
  };
  tables: {
    babies: Baby[];
    careEvents: CareEvent[];
    feedingDetails: FeedingDetail[];
    feedingSegments: FeedingSegment[];
    diaperDetails: DiaperDetail[];
    appState: LocalAppState[];
    localMutations: LocalMutation[];
    syncStates: LocalSyncState[];
    localConflicts: LocalConflict[];
  };
};

export type EncryptedLocalBackup = {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  encryption: {
    algorithm: "AES-GCM";
    keyLength: 256;
    kdf: "PBKDF2-SHA-256";
    iterations: number;
    salt: string;
    iv: string;
  };
  ciphertext: string;
};

export type LocalBackupSummary = {
  babyCount: number;
  activeEventCount: number;
  feedingCount: number;
  diaperCount: number;
  deletedEventCount: number;
  pendingMutationCount: number;
  firstOccurredAt: string | null;
  lastOccurredAt: string | null;
};

export type LocalBackupBabySummary = {
  id: string;
  displayName: string;
  birthDate: string;
  activeEventCount: number;
  feedingCount: number;
  diaperCount: number;
};

export type RestoreLocalBackupResult = {
  babyCount: number;
  eventCount: number;
  mutationCount: number;
};

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function deriveBackupKey(password: string, salt: Uint8Array, usage: KeyUsage) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

export async function collectLocalBackup(db: HaruwaDatabase): Promise<LocalBackupPayload> {
  const tables = await db.transaction(
    "r",
    [
      db.babies,
      db.careEvents,
      db.feedingDetails,
      db.feedingSegments,
      db.diaperDetails,
      db.appState,
      db.localMutations,
      db.syncStates,
      db.localConflicts,
    ],
    async () => ({
      babies: await db.babies.toArray(),
      careEvents: await db.careEvents.toArray(),
      feedingDetails: await db.feedingDetails.toArray(),
      feedingSegments: await db.feedingSegments.toArray(),
      diaperDetails: await db.diaperDetails.toArray(),
      appState: await db.appState.toArray(),
      localMutations: await db.localMutations.toArray(),
      syncStates: await db.syncStates.toArray(),
      localConflicts: await db.localConflicts.toArray(),
    }),
  );

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    database: { name: db.name, schemaVersion: db.verno },
    tables,
  };
}

export function summarizeLocalBackup(backup: LocalBackupPayload): LocalBackupSummary {
  const activeEvents = backup.tables.careEvents.filter((event) => !event.deletedAt);
  const occurredAtValues = activeEvents.map((event) => event.occurredAt).sort();

  return {
    babyCount: backup.tables.babies.length,
    activeEventCount: activeEvents.length,
    feedingCount: activeEvents.filter((event) => event.eventType === "FEEDING").length,
    diaperCount: activeEvents.filter((event) => event.eventType === "DIAPER").length,
    deletedEventCount: backup.tables.careEvents.length - activeEvents.length,
    pendingMutationCount: backup.tables.localMutations.length,
    firstOccurredAt: occurredAtValues[0] ?? null,
    lastOccurredAt: occurredAtValues.at(-1) ?? null,
  };
}

export function summarizeBackupBabies(backup: LocalBackupPayload): LocalBackupBabySummary[] {
  return backup.tables.babies
    .filter((baby) => !baby.archivedAt)
    .map((baby) => {
      const events = backup.tables.careEvents.filter((event) => event.babyId === baby.id && !event.deletedAt);
      return {
        id: baby.id,
        displayName: baby.displayName,
        birthDate: baby.birthDate,
        activeEventCount: events.length,
        feedingCount: events.filter((event) => event.eventType === "FEEDING").length,
        diaperCount: events.filter((event) => event.eventType === "DIAPER").length,
      };
    })
    .sort((left, right) => right.activeEventCount - left.activeEventCount || left.displayName.localeCompare(right.displayName));
}

function assertRestorableBackup(backup: LocalBackupPayload) {
  if (backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION || !backup.tables) {
    throw new Error("BACKUP_FORMAT_UNSUPPORTED");
  }
  const babyIds = new Set(backup.tables.babies.map((baby) => baby.id));
  if (babyIds.size !== backup.tables.babies.length) throw new Error("BACKUP_DATA_INVALID");
  const eventIds = new Set(backup.tables.careEvents.map((event) => event.id));
  if (eventIds.size !== backup.tables.careEvents.length) throw new Error("BACKUP_DATA_INVALID");
  if (backup.tables.careEvents.some((event) => !babyIds.has(event.babyId))) throw new Error("BACKUP_DATA_INVALID");
}

export async function restoreLocalBackup(
  db: HaruwaDatabase,
  backup: LocalBackupPayload,
  targetScopeId: string,
  selectedBabyIds: string[],
): Promise<RestoreLocalBackupResult> {
  assertRestorableBackup(backup);
  const selected = new Set(selectedBabyIds);
  const babies = backup.tables.babies
    .filter((baby) => selected.has(baby.id) && !baby.archivedAt)
    .map((baby) => ({ ...baby, scopeId: targetScopeId, archivedAt: null }));
  if (babies.length === 0 || babies.length !== selected.size) throw new Error("BACKUP_BABY_SELECTION_INVALID");

  const restoredBabyIds = new Set(babies.map((baby) => baby.id));
  const sourceEvents = backup.tables.careEvents.filter((event) => restoredBabyIds.has(event.babyId));
  const eventIds = new Set(sourceEvents.map((event) => event.id));
  const feedingDetails = backup.tables.feedingDetails.filter((detail) => eventIds.has(detail.eventId));
  const breastEventIds = new Set(feedingDetails.filter((detail) => detail.method === "BREAST").map((detail) => detail.eventId));
  const events = sourceEvents.map((event) => ({
    ...event,
    scopeId: targetScopeId,
    endedAt: breastEventIds.has(event.id) && !event.endedAt ? backup.exportedAt : event.endedAt,
  }));
  const feedingSegments = backup.tables.feedingSegments
    .filter((segment) => eventIds.has(segment.eventId))
    .map((segment) => breastEventIds.has(segment.eventId) && !segment.endedAt ? { ...segment, endedAt: backup.exportedAt } : segment);
  const diaperDetails = backup.tables.diaperDetails.filter((detail) => eventIds.has(detail.eventId));

  const mutationTimestamp = Date.now();
  const mutations: LocalMutation[] = [
    ...babies.map((baby, index) => ({
      id: createUuidV7(),
      scopeId: targetScopeId,
      entityId: baby.id,
      operation: "CREATE" as const,
      entityType: "BABY" as const,
      payload: baby,
      baseVersion: null,
      createdAt: new Date(mutationTimestamp + index).toISOString(),
      attempts: 0,
      lastError: null,
    })),
    ...events.map((event, index) => ({
      id: createUuidV7(),
      scopeId: targetScopeId,
      entityId: event.id,
      operation: "CREATE" as const,
      entityType: "CARE_EVENT" as const,
      payload: { event },
      baseVersion: null,
      createdAt: new Date(mutationTimestamp + babies.length + index).toISOString(),
      attempts: 0,
      lastError: null,
    })),
  ];

  await db.transaction(
    "rw",
    [db.babies, db.careEvents, db.feedingDetails, db.feedingSegments, db.diaperDetails, db.appState, db.localMutations, db.syncStates, db.localConflicts],
    async () => {
      const [existingBabies, existingEvents] = await Promise.all([
        db.babies.where("scopeId").equals(targetScopeId).count(),
        db.careEvents.where("scopeId").equals(targetScopeId).count(),
      ]);
      if (existingBabies > 0 || existingEvents > 0) throw new Error("RESTORE_TARGET_NOT_EMPTY");

      const state = await db.appState.get(targetScopeId);
      if (!state) throw new Error("RESTORE_TARGET_NOT_READY");
      await db.babies.bulkPut(babies);
      if (events.length > 0) await db.careEvents.bulkPut(events);
      if (feedingDetails.length > 0) await db.feedingDetails.bulkPut(feedingDetails);
      if (feedingSegments.length > 0) await db.feedingSegments.bulkPut(feedingSegments);
      if (diaperDetails.length > 0) await db.diaperDetails.bulkPut(diaperDetails);
      if (mutations.length > 0) await db.localMutations.bulkPut(mutations);
      await db.syncStates.delete(targetScopeId);
      await db.localConflicts.where("scopeId").equals(targetScopeId).delete();
      await db.appState.put({
        ...state,
        activeBabyId: babies[0].id,
        activeTimers: [],
        updatedAt: new Date().toISOString(),
      });
    },
  );

  return { babyCount: babies.length, eventCount: events.length, mutationCount: mutations.length };
}

export async function encryptLocalBackup(backup: LocalBackupPayload, password: string): Promise<EncryptedLocalBackup> {
  if (password.length < 8) throw new Error("BACKUP_PASSWORD_TOO_SHORT");

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(password, salt, "encrypt");
  const plaintext = new TextEncoder().encode(JSON.stringify(backup));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);

  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: BACKUP_VERSION,
    encryption: {
      algorithm: "AES-GCM",
      keyLength: 256,
      kdf: "PBKDF2-SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
    },
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  };
}

export async function decryptLocalBackup(encrypted: EncryptedLocalBackup, password: string): Promise<LocalBackupPayload> {
  if (encrypted.format !== ENCRYPTED_BACKUP_FORMAT || encrypted.version !== BACKUP_VERSION) {
    throw new Error("BACKUP_FORMAT_UNSUPPORTED");
  }

  const salt = base64ToBytes(encrypted.encryption.salt);
  const iv = base64ToBytes(encrypted.encryption.iv);
  const key = await deriveBackupKey(password, salt, "decrypt");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    base64ToBytes(encrypted.ciphertext),
  );
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as LocalBackupPayload;

  if (parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION) {
    throw new Error("BACKUP_FORMAT_UNSUPPORTED");
  }

  return parsed;
}

export function backupFileName(exportedAt: string) {
  const timestamp = exportedAt.replace(/[:.]/g, "-");
  return `haruwa-device-backup-${timestamp}.haruwa-backup`;
}
