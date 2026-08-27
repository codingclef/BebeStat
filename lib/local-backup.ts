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
