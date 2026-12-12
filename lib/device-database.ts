import Dexie from "dexie";
import { EXTRA_STORAGE_WORKER_URL } from "./extra-storage";
import { BebeStatDatabase } from "./local-db";

export const LOCAL_DATABASE_NAME = "bebestat-local";
const LEGACY_DATABASE_NAME = "haruwa-local";
const ARCHIVE_PREFIX = "bebestat-retired-";
const MIGRATION_KEY = "legacy-device-database";
const BOOTSTRAP_LOCK = "bebestat-device-storage";
const RETIRED_KEY_PATH = "__bebestatRetiredKey";
const SCHEMA_BLOCK_TIMEOUT_MS = 2_000;

let database: Promise<BebeStatDatabase> | undefined;

async function openExistingDatabase(name: string) {
  const exists = typeof indexedDB.databases === "function"
    ? (await indexedDB.databases()).some((database) => database.name === name)
    : await new Promise<boolean>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onupgradeneeded = () => { request.transaction!.abort(); resolve(false); };
      request.onsuccess = () => { request.result.close(); resolve(true); };
      request.onerror = () => reject(request.error);
    });
  return exists ? new Dexie(name).open() : null;
}

export function openLegacyDatabase() {
  return openExistingDatabase(LEGACY_DATABASE_NAME);
}

function isArchived(database: Dexie) {
  return database.tables.some(({ name }) => name.startsWith(ARCHIVE_PREFIX));
}

function changeArchive(database: Dexie, tables: string[], archive: boolean) {
  const nextVersion = database.backendDB().version + 1;
  database.close();
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(database.name, nextVersion);
    let expired = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    request.onblocked = () => {
      timeout ??= setTimeout(() => {
        expired = true;
        reject(new Error("Device database is open in another window"));
      }, SCHEMA_BLOCK_TIMEOUT_MS);
    };
    request.onerror = () => { clearTimeout(timeout); reject(request.error); };
    request.onupgradeneeded = () => {
      clearTimeout(timeout);
      const transaction = request.transaction!;
      if (expired) {
        transaction.abort();
        return;
      }
      for (const name of tables) {
        if (!archive) {
          request.result.deleteObjectStore(name);
          transaction.objectStore(ARCHIVE_PREFIX + name).name = name;
          continue;
        }
        const original = transaction.objectStore(name);
        original.name = ARCHIVE_PREFIX + name;
        // Keep the schema names and indexes visible to old Dexie builds, but
        // reject writes using their original key paths if a cached page returns.
        const retired = request.result.createObjectStore(name, { keyPath: RETIRED_KEY_PATH });
        for (const indexName of Array.from(original.indexNames)) {
          const { keyPath, unique, multiEntry } = original.index(indexName);
          retired.createIndex(indexName, keyPath, { unique, multiEntry });
        }
      }
    };
    request.onsuccess = () => {
      clearTimeout(timeout);
      request.result.close();
      resolve();
    };
  });
}

export async function soleWindowCanMigrate() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker?.scriptURL.endsWith(EXTRA_STORAGE_WORKER_URL)) return false;
  return new Promise<boolean>((resolve) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => finish(false), 400);
    function finish(ready: boolean) {
      window.clearTimeout(timeout);
      channel.port1.close();
      resolve(ready);
    }
    channel.port1.onmessage = (event: MessageEvent<unknown>) => finish(event.data === true);
    try {
      worker!.postMessage("CHECK_BEBESTAT_STORAGE_CUTOVER", [channel.port2]);
    } catch {
      finish(false);
    }
  });
}

export async function openDeviceDatabase(canMigrate: () => Promise<boolean>) {
  const target = new BebeStatDatabase(LOCAL_DATABASE_NAME);
  const tables = target.tables.filter(({ name }) => name !== "storageMigrations").map(({ name }) => name);
  if (await target.storageMigrations.get(MIGRATION_KEY)) return target;
  const legacy = await openLegacyDatabase();
  const alreadyArchived = legacy !== null && isArchived(legacy);
  legacy?.close();

  if (!alreadyArchived && !await canMigrate()) {
    target.close();
    return new BebeStatDatabase(LEGACY_DATABASE_NAME);
  }

  if (!alreadyArchived) {
    // Use the existing forward upgrades before archiving an older schema.
    const original = await new BebeStatDatabase(LEGACY_DATABASE_NAME).open();
    await changeArchive(original, tables, true);
  }

  const source = await openLegacyDatabase();
  if (!source || !isArchived(source)) throw new Error("Unable to read the retired device database");
  const archived = tables.map((name) => ARCHIVE_PREFIX + name);
  try {
    const rows = await source.transaction("r", archived, () =>
      Promise.all(archived.map((name) => source.table(name).toArray())),
    );
    await target.transaction("rw", target.tables, async () => {
      if (await target.storageMigrations.get(MIGRATION_KEY)) return;
      for (const [index, name] of tables.entries()) {
        await target.table(name).bulkAdd(rows[index]);
      }
      await target.storageMigrations.put("complete", MIGRATION_KEY);
    });
    return target;
  } catch (cause) {
    // The copy and marker commit together. Restore the original namespaces on
    // failure so the normal app and rescue page can still open the source.
    if (await target.storageMigrations.get(MIGRATION_KEY)) return target;
    try {
      await changeArchive(source, tables, false);
      target.close();
      return new BebeStatDatabase(LEGACY_DATABASE_NAME);
    } catch {
      throw cause;
    }
  } finally {
    source.close();
  }
}

export function getBebeStatDatabase(): Promise<BebeStatDatabase> {
  if (typeof window === "undefined") throw new Error("BebeStat device database is only available in the browser");
  // The chosen database is fixed for the life of this document, including when
  // the service worker installs while the app is still open.
  return database ??= navigator.locks
    ? Promise.resolve(navigator.locks.request(BOOTSTRAP_LOCK, () => openDeviceDatabase(soleWindowCanMigrate)))
    : openDeviceDatabase(async () => false);
}

export async function readDeviceDatabaseForBackup<T>(read: (db: Dexie, prefix?: string) => Promise<T>) {
  let canonical: Dexie | null = null;
  let complete = false;
  let canonicalReadable = false;
  try {
    canonical = await openExistingDatabase(LOCAL_DATABASE_NAME);
    complete = Boolean(await canonical?.table("storageMigrations").get(MIGRATION_KEY));
    canonicalReadable = true;
  } catch {
    // If cutover cannot be confirmed, the original stores remain readable.
  }
  try {
    if (canonical && complete) return await read(canonical);
    const fallbackName = canonicalReadable ? LOCAL_DATABASE_NAME : LEGACY_DATABASE_NAME;
    const source = await openLegacyDatabase()
      ?? (canonicalReadable ? canonical : null)
      ?? new BebeStatDatabase(fallbackName);
    try {
      return await read(source, isArchived(source) ? ARCHIVE_PREFIX : undefined);
    } finally {
      if (source !== canonical) source.close();
    }
  } finally {
    canonical?.close();
  }
}

export async function clearRetiredDeviceRecords(active: BebeStatDatabase) {
  if (active.name !== LOCAL_DATABASE_NAME) return;
  const retired = await openLegacyDatabase();
  if (!retired) return;
  try {
    const tables = retired.tables.filter(({ name }) => name.startsWith(ARCHIVE_PREFIX));
    if (tables.length) await retired.transaction("rw", tables, () => Promise.all(tables.map((table) => table.clear())));
  } finally {
    retired.close();
  }
}
