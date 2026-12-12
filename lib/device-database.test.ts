import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearRetiredDeviceRecords, openDeviceDatabase, openLegacyDatabase, readDeviceDatabaseForBackup } from "./device-database";
import { BebeStatDatabase } from "./local-db";
import { collectDeviceBackup } from "./local-backup";
import { browserAuthStorage, clearRetiredAuthSession, migrateAuthSession } from "./supabase-client";

afterEach(async () => {
  vi.restoreAllMocks();
  await Dexie.delete("haruwa-local");
  await Dexie.delete("bebestat-local");
});

describe("device storage cutover", () => {
  it("exports an empty BebeStat backup without creating a legacy database or committing cutover", async () => {
    const backup = await collectDeviceBackup();
    expect(backup.database.name).toBe("bebestat-local");
    expect(backup.tables.careEvents).toEqual([]);
    expect((await collectDeviceBackup()).database.name).toBe("bebestat-local");
    expect(await Dexie.exists("haruwa-local")).toBe(false);

    const db = new BebeStatDatabase();
    await db.open();
    expect(await db.storageMigrations.count()).toBe(0);
    db.close();
  });

  it("keeps the authoritative data on a blocked startup, then copies once and fences cached clients", async () => {
    const old = await openDeviceDatabase(async () => false);
    expect(old.name).toBe("haruwa-local");
    const active = { scopeId: "family", activeTimers: [{ eventId: "feeding", activeSide: "LEFT" }] };
    const pending = { id: "pending", scopeId: "family", entityId: "feeding" };
    const interval = { babyId: "baby", kind: "FORMULA", scopeId: "family", pending: { minutes: 210 } };
    const cursor = { scopeId: "family", lastPulledId: "sleep", lastPulledUpdatedAt: "2026-12-08T00:00:00Z" };
    await old.table("appState").put(active);
    await old.table("localMutations").put(pending);
    await old.table("feedingIntervals").put(interval);
    await old.table("syncStates").put(cursor);
    old.close();
    const backupSource = await readDeviceDatabaseForBackup(async (db, prefix) => ({
      name: db.name, record: await db.table((prefix ?? "") + "appState").get("family"),
    }));
    expect(backupSource).toEqual({ name: "haruwa-local", record: active });

    const current = await openDeviceDatabase(async () => true);
    expect(current.name).toBe("bebestat-local");
    expect(await current.appState.get("family")).toEqual(active);
    expect(await current.localMutations.get("pending")).toEqual(pending);
    expect(await current.feedingIntervals.get(["baby", "FORMULA"])).toEqual(interval);
    expect(await current.syncStates.get("family")).toEqual(cursor);
    const cached = await new BebeStatDatabase("haruwa-local").open();
    await expect(cached.table("appState").put(active)).rejects.toMatchObject({ name: "DataError" });
    await expect(cached.table("feedingIntervals").put(interval)).rejects.toMatchObject({ name: "DataError" });
    cached.close();

    await current.appState.delete("family");
    current.close();
    const reopened = await openDeviceDatabase(async () => false);
    expect(reopened.name).toBe("bebestat-local");
    expect(await reopened.appState.get("family")).toBeUndefined();

    const original = await openLegacyDatabase();
    expect(await original!.table("bebestat-retired-appState").get("family")).toEqual(active);
    original!.close();
    await clearRetiredDeviceRecords(reopened);
    expect(await reopened.localMutations.get("pending")).toEqual(pending);
    reopened.close();
    const retired = await openLegacyDatabase();
    expect(await retired!.table("bebestat-retired-appState").count()).toBe(0);
    expect(retired!.backendDB().transaction("appState").objectStore("appState").keyPath).toBe("__bebestatRetiredKey");
    retired!.close();
  });

  it("exports an older device schema without initializing the new database", async () => {
    const older = new Dexie("haruwa-local");
    older.version(7).stores({ babies: "id", careEvents: "id" });
    await older.table("babies").put({ id: "baby", scopeId: "family" });
    await older.table("careEvents").put({ id: "feeding", babyId: "baby", scopeId: "family", eventType: "FEEDING" });
    older.close();

    const backup = await collectDeviceBackup();
    expect(backup.tables.careEvents).toHaveLength(1);
    expect(backup.tables.solidFoodPresets).toEqual([]);
    expect(backup.database).toEqual({ name: "bebestat-local", schemaVersion: 7 });
    expect(await Dexie.exists("bebestat-local")).toBe(false);
  });

  it("restores the old stores after an aborted copy and retries on a later eligible launch", async () => {
    const original = await new BebeStatDatabase("haruwa-local").open();
    const record = { scopeId: "family", activeTimers: [] };
    await original.table("appState").put(record);
    original.close();

    const target = await new BebeStatDatabase().open();
    await target.table("appState").put({ scopeId: "family", activeTimers: ["collision"] });
    target.close();
    const fallback = await openDeviceDatabase(async () => true);
    expect(fallback.name).toBe("haruwa-local");
    expect(await fallback.appState.get("family")).toEqual(record);
    await fallback.appState.update("family", { activeBabyId: "baby" });
    fallback.close();

    await Dexie.delete("bebestat-local");
    const recovered = await openDeviceDatabase(async () => true);
    expect(await recovered.appState.get("family")).toEqual({ ...record, activeBabyId: "baby" });
    recovered.close();
  });
});

describe("phone login storage migration", () => {
  function localStorageFixture(): Storage {
    const entries = new Map<string, string>();
    return {
      get length() { return entries.size; },
      clear: () => entries.clear(),
      getItem: (key) => entries.get(key) ?? null,
      key: (index) => [...entries.keys()][index] ?? null,
      removeItem: (key) => { entries.delete(key); },
      setItem: (key, value) => { entries.set(key, value); },
    };
  }

  it("copies the current OTP session once and never resurrects a legacy session after logout", () => {
    const storage = localStorageFixture();
    storage.setItem("haruwa-auth", "existing-session");
    migrateAuthSession(storage);
    expect(storage.getItem("bebestat-auth")).toBe("existing-session");
    expect(storage.getItem("haruwa-auth")).toBeNull();
    storage.removeItem("bebestat-auth");
    storage.setItem("haruwa-auth", "old-page-session");
    migrateAuthSession(storage);
    expect(storage.getItem("bebestat-auth")).toBeNull();
    clearRetiredAuthSession(storage);
    expect(storage.getItem("haruwa-auth")).toBeNull();
  });

  it("uses legacy auth on quota failure and lets a canonical session win after space is available", async () => {
    const storage = localStorageFixture();
    storage.setItem("haruwa-auth", "old-session");
    const failure = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError"); });
    const fallback = await browserAuthStorage(storage, async () => true);
    expect(fallback.storageKey).toBe("haruwa-auth");
    expect(fallback.storage?.getItem(fallback.storageKey)).toBe("old-session");
    fallback.storage?.setItem(fallback.storageKey, "refreshed-session");
    expect(fallback.storage?.getItem(fallback.storageKey)).toBe("refreshed-session");
    expect(storage.getItem("haruwa-auth")).toBe("old-session");
    failure.mockRestore();
    storage.setItem("bebestat-auth", "new-session");
    migrateAuthSession(storage);
    expect(storage.getItem("bebestat-auth")).toBe("new-session");
    expect(storage.getItem("haruwa-auth")).toBeNull();
  });

  it("logs out both token copies when startup was interrupted after the copy", async () => {
    const storage = localStorageFixture();
    storage.setItem("bebestat-auth-migrated", "0");
    storage.setItem("haruwa-auth", "old-session");
    storage.setItem("bebestat-auth", "copied-session");
    expect((await browserAuthStorage(storage, async () => false)).storageKey).toBe("bebestat-auth");

    clearRetiredAuthSession(storage);
    storage.removeItem("bebestat-auth");
    expect(storage.getItem("haruwa-auth")).toBeNull();
    expect((await browserAuthStorage(storage, async () => false)).storageKey).toBe("bebestat-auth");
    expect(storage.getItem("bebestat-auth")).toBeNull();
  });
});
