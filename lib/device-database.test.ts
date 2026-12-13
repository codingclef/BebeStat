import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearRetiredDeviceRecords, getBebeStatDatabase } from "./device-database";
import { BebeStatDatabase } from "./local-db";
import { collectDeviceBackup } from "./local-backup";

afterEach(async () => {
  vi.unstubAllGlobals();
  await Dexie.delete("haruwa-local");
  await Dexie.delete("bebestat-local");
});

describe("BebeStat device storage", () => {
  it("opens only the BebeStat database and preserves its active state and pending edits", async () => {
    vi.stubGlobal("window", {});
    const current = new BebeStatDatabase();
    await current.open();
    const state = {
      scopeId: "family", activeBabyId: "baby", deviceId: "phone", updatedAt: "2026-12-13T00:00:00Z",
      activeTimers: [{ eventId: "feeding", babyId: "baby", activeSide: "LEFT" as const, paused: false }],
    };
    await current.appState.put(state);
    await current.table("localMutations").put({ id: "pending", scopeId: "family", entityId: "feeding" });
    current.close();

    const device = await getBebeStatDatabase();
    try {
      expect(device.name).toBe("bebestat-local");
      expect(await device.appState.get("family")).toEqual(state);
      expect(await device.localMutations.get("pending")).toBeDefined();
      expect(await Dexie.exists("haruwa-local")).toBe(false);
    } finally {
      device.close();
    }
  });

  it("reads an existing BebeStat backup independently of the current app schema", async () => {
    const older = new Dexie("bebestat-local");
    older.version(7).stores({ babies: "id", careEvents: "id" });
    await older.table("babies").put({ id: "baby", scopeId: "family" });
    await older.table("careEvents").put({ id: "feeding", babyId: "baby", scopeId: "family", eventType: "FEEDING" });
    older.close();

    const backup = await collectDeviceBackup();
    expect(backup.tables.careEvents).toHaveLength(1);
    expect(backup.tables.solidFoodPresets).toEqual([]);
    expect(backup.database).toEqual({ name: "bebestat-local", schemaVersion: 7 });
    expect(await Dexie.exists("haruwa-local")).toBe(false);
  });

  it("keeps an only copy in retired storage and clears a completed copy only at logout", async () => {
    const retired = new Dexie("haruwa-local");
    retired.version(11).stores({ "bebestat-retired-appState": "scopeId" });
    await retired.table("bebestat-retired-appState").put({ scopeId: "family", activeTimers: [] });
    retired.close();

    const current = new BebeStatDatabase();
    await current.open();
    const readCount = async () => {
      await retired.open();
      try {
        return await retired.table("bebestat-retired-appState").count();
      } finally {
        retired.close();
      }
    };
    try {
      await clearRetiredDeviceRecords(current);
      expect(await readCount()).toBe(1);
      await current.storageMigrations.put("complete", "legacy-device-database");
      await clearRetiredDeviceRecords(current);
      expect(await readCount()).toBe(0);
    } finally {
      current.close();
    }
  });
});
