import Dexie from "dexie";
import { reconcileFamilyChildPhotoCache } from "./child-photo-cache";
import { reconcileDeviceChildPhotos } from "./child-photo-device";
import { BebeStatDatabase } from "./local-db";

export const LOCAL_DATABASE_NAME = "bebestat-local";
const LEGACY_DATABASE_NAME = "haruwa-local";
const ARCHIVE_PREFIX = "bebestat-retired-";
const MIGRATION_KEY = "legacy-device-database";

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

export function getBebeStatDatabase(): Promise<BebeStatDatabase> {
  if (typeof window === "undefined") throw new Error("BebeStat device database is only available in the browser");
  if (!database) {
    const device = new BebeStatDatabase(LOCAL_DATABASE_NAME);
    database = device.open().then(async () => {
      await reconcileDeviceChildPhotos(device).catch(() => undefined);
      await reconcileFamilyChildPhotoCache(device).catch(() => undefined);
      return device;
    });
  }
  return database;
}

export async function readDeviceDatabaseForBackup<T>(read: (db: Dexie) => Promise<T>) {
  // Open existing stores without app schema upgrades so rescue can read a database
  // even when normal app startup fails. A new device gets an empty canonical backup.
  const source = await openExistingDatabase(LOCAL_DATABASE_NAME) ?? new BebeStatDatabase(LOCAL_DATABASE_NAME);
  try {
    return await read(source);
  } finally {
    source.close();
  }
}

export async function clearRetiredDeviceRecords(active: BebeStatDatabase) {
  // The completed copy is required before logout can clear the retired copy.
  if (active.name !== LOCAL_DATABASE_NAME || await active.storageMigrations.get(MIGRATION_KEY) !== "complete") return;
  const retired = await openExistingDatabase(LEGACY_DATABASE_NAME);
  if (!retired) return;
  try {
    const tables = retired.tables.filter(({ name }) => name.startsWith(ARCHIVE_PREFIX));
    if (tables.length) await retired.transaction("rw", tables, () => Promise.all(tables.map((table) => table.clear())));
  } finally {
    retired.close();
  }
}
