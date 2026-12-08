import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { getWeightRecords, weeklyPointLayout } from "./analysis-visualization";
import { CareRepository } from "./care-repository";
import { BebeStatDatabase } from "./local-db";
import { analyzeLocalBackupMerge, buildMergedLocalBackup, collectLocalBackup, decryptLocalBackup, encryptLocalBackup, restoreLocalBackup } from "./local-backup";

describe("supplement and growth records", () => {
  it("stores offline records independently of presets and keeps old weight points across backup and restore", async () => {
    const source = new BebeStatDatabase("extra-record-source");
    const target = new BebeStatDatabase("extra-record-target");
    try {
      const repo = new CareRepository(source);
      await repo.initialize();
      const { id: babyId } = await repo.createBaby({ displayName: "하루", birthDate: "2025-01-01" });
      const { id: other } = await repo.createBaby({ displayName: "이틀", birthDate: "2025-01-01" });
      const preset = await repo.saveSupplementPreset(babyId, "  비타민 D  ");
      await expect(repo.saveSupplementPreset(babyId, "비타민 d")).rejects.toThrow("SUPPLEMENT_NAME_TAKEN");
      const otherPreset = await repo.saveSupplementPreset(other, "유산균");
      const at = new Date(Date.now() - 86_400_000).toISOString();
      await expect(repo.recordExtra(babyId, at, { kind: "SUPPLEMENT", name: otherPreset.name }, otherPreset.id)).rejects.toThrow("SUPPLEMENT_PRESET_CHANGED");
      const supplement = await repo.recordExtra(babyId, at, { kind: "SUPPLEMENT", name: preset.name }, preset.id);
      await repo.saveSupplementPreset(babyId, "비타민 D 새 이름", preset.id);
      await repo.saveSupplementPreset(babyId, "", preset.id, true);
      await repo.updateEvent({ eventId: supplement, babyId, occurredAt: at, note: null });
      expect((await source.extraCareEvents.get(supplement))?.extra).toEqual({ kind: "SUPPLEMENT", name: "비타민 D" });
      await expect(repo.recordExtra(babyId, at, { kind: "GROWTH", heightMm: null, weightG: null })).rejects.toThrow("EXTRA_RECORD_INVALID");
      const oldWeightAt = new Date(Date.now() - 200 * 86_400_000).toISOString();
      await repo.recordMeasurement({ babyId, occurredAt: oldWeightAt, kind: "WEIGHT", value: 4300 });
      const growth = await repo.recordExtra(babyId, oldWeightAt, { kind: "GROWTH", heightMm: 625, weightG: 6850 });
      await repo.recordExtra(babyId, at, { kind: "GROWTH", heightMm: 625, weightG: null });
      expect(getWeightRecords(await repo.snapshot(), babyId).map(({ valueG }) => valueG).sort((a, b) => a - b)).toEqual([4300, 6850]);
      expect((await repo.timelineSnapshot(babyId, Date.now() - 3 * 86_400_000, "MEASUREMENT")).hasOlder).toBe(true);
      expect(await source.careEvents.get(growth)).toBeUndefined();
      expect(await source.localMutations.where("entityId").equals(growth).count()).toBe(0);

      // A never-accepted record on a fast device can leave a future-dated
      // tombstone. Restoring it must not reject the rest of the backup.
      await source.extraCareEvents.update(growth, {
        occurredAt: new Date(Date.now() + 3_600_000).toISOString(),
        deletedAt: new Date().toISOString(),
      });
      const backup = await collectLocalBackup(source);
      const encrypted = await encryptLocalBackup({ ...backup, version: 2 }, "test-password");
      expect(encrypted.version).toBe(2);
      await new CareRepository(target, "restored-family").initialize();
      await restoreLocalBackup(target, await decryptLocalBackup(encrypted, "test-password"), "restored-family", [babyId]);
      expect(await target.extraCareEvents.count()).toBe(3);
      expect(await target.extraCareEvents.get(growth)).toMatchObject({ deletedAt: expect.any(String) });
      expect(await target.supplementPresets.count()).toBe(1);
      expect(await target.supplementPresets.get(preset.id)).toMatchObject({ scopeId: "restored-family", archivedAt: expect.any(String) });
      expect(await target.careEvents.count()).toBe(1);
      expect(await target.extraMutations.count()).toBe(4);
      // A legacy logout removes the parent rows. Its new-only orphan rows
      // cannot leak into unauthenticated rescue or another baby's snapshot.
      await source.babies.where("scopeId").equals("local-family").delete();
      expect((await collectLocalBackup(source)).tables.careEvents.some((event) => event.extra)).toBe(false);
    } finally {
      await Promise.all([source.delete(), target.delete()]);
    }
  });

  it("centers isolated marks and anchors a pill cluster at the exact matching stool time", () => {
    const min = (minute: number) => minute * 60_000;
    const stool = (eventId: string, at: number) => ({ eventId, at: min(at), hasUrine: false, hasStool: true });
    const pill = (eventId: string, at: number) => ({ eventId, at: min(at), name: "영양제" });
    const result = weeklyPointLayout({
      start: 0,
      urineMarks: [],
      solidFoodMarks: [],
      stoolMarks: [stool("paired", 500), stool("alone", 900)],
      supplementMarks: [pill("first", 480), pill("matched", 500), pill("solo", 660)],
    });
    expect([...result.pairedStools]).toEqual(["paired"]);
    expect(result.pills).toMatchObject([
      { eventId: "matched", at: min(500), paired: true, count: 2 },
      { eventId: "solo", at: min(660), paired: false, count: 1 },
    ]);
  });
});

it("isolates food presets and retains distinct memos across editing, deletion, and backup merge", async () => {
  const source = new BebeStatDatabase("solid-food-source");
  const target = new BebeStatDatabase("solid-food-target");
  try {
    const repo = new CareRepository(source);
    await repo.initialize();
    const { id: babyId } = await repo.createBaby({ displayName: "하루", birthDate: "2025-01-01" });
    const supplement = await repo.saveSupplementPreset(babyId, "쌀미음");
    for (const name of ["미음\u0000", "\uD800미음"]) {
      await expect(repo.saveSupplementPreset(babyId, name, undefined, false, true)).rejects.toThrow("SUPPLEMENT_NAME_INVALID");
    }
    expect(await source.solidFoodMutations.count()).toBe(0);
    const food = await repo.saveSupplementPreset(babyId, "쌀미음", undefined, false, true);
    const extra = { kind: "SOLID_FOOD", name: food.name } as const;
    const at = new Date(Date.now() - 60_000).toISOString();
    await expect(repo.recordExtra(babyId, at, extra, supplement.id)).rejects.toThrow("SUPPLEMENT_PRESET_CHANGED");
    await expect(repo.recordExtra(babyId, at, extra, food.id, "🥣".repeat(1001))).rejects.toThrow("EXTRA_RECORD_INVALID");
    const eventId = await repo.recordExtra(babyId, at, extra, food.id, "한 숟가락");
    const otherId = await repo.recordExtra(babyId, at, extra, food.id, "두 숟가락");
    await repo.saveSupplementPreset(babyId, "현미 미음", food.id, false, true);
    await repo.saveSupplementPreset(babyId, "", food.id, true, true);
    await repo.updateEvent({ eventId, babyId, occurredAt: at, note: null });
    expect((await source.solidFoodEvents.get(eventId))?.note).toBeNull();
    await repo.updateEvent({ eventId, babyId, occurredAt: at, note: "잘 먹었어요\n세 숟가락" });
    await repo.deleteEvent(eventId);
    await repo.restoreEvent(eventId);
    expect(await source.extraCareEvents.count()).toBe(0);
    expect(await source.extraMutations.count()).toBe(1);
    expect((await repo.timelineSnapshot(babyId, Date.parse(at) - 1, null)).events.find(({ id }) => id === eventId))
      .toMatchObject({ note: "잘 먹었어요\n세 숟가락", extra });

    const legacy = new Dexie(source.name);
    legacy.version(8).stores({
      extraCareEvents: "id, scopeId, [scopeId+occurredAt], [babyId+occurredAt], [scopeId+extra.weightG]",
      extraMutations: "id, scopeId, entityId",
      supplementPresets: "id, scopeId, [scopeId+babyId]",
    });
    source.close();
    try {
      await legacy.open();
      expect(await legacy.table("extraCareEvents").count()).toBe(0);
      expect(await legacy.table("extraMutations").count()).toBe(1);
      expect(await legacy.table("supplementPresets").count()).toBe(1);
    } finally {
      legacy.close();
      await source.open();
    }

    const encrypted = await encryptLocalBackup(await collectLocalBackup(source), "test-password");
    expect(encrypted.version).toBe(3);
    const backup = await decryptLocalBackup(encrypted, "test-password");
    const preview = analyzeLocalBackupMerge([eventId, otherId].map((id) => ({
      id, label: id, backup: { ...backup, tables: { ...backup.tables, careEvents: backup.tables.careEvents.filter((event) => event.id === id) } },
    })));
    expect(preview.duplicateCandidates).toEqual([]);
    await new CareRepository(target, "restored-family").initialize();
    await restoreLocalBackup(target, buildMergedLocalBackup(preview, [babyId], {}), "restored-family", [babyId]);
    expect(await target.solidFoodEvents.count()).toBe(2);
    expect(await target.solidFoodPresets.get(food.id)).toMatchObject({ archivedAt: expect.any(String), name: "현미 미음" });
    expect((await target.solidFoodEvents.get(eventId))?.note).toBe("잘 먹었어요\n세 숟가락");
  } finally {
    await Promise.all([source.delete(), target.delete()]);
  }
});
