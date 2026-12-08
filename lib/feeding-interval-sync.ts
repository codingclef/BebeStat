import type { SupabaseClient } from "@supabase/supabase-js";
import type { BabyFeedingInterval, FeedingIntervalEdit, FeedingIntervalKind } from "./domain";
import type { BebeStatDatabase } from "./local-db";
import { isFeedingIntervalMinutes, isStoredFeedingIntervalMinutes } from "./next-feeding";

function storedInterval(value: unknown): FeedingIntervalEdit | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (!isStoredFeedingIntervalMinutes(row.minutes) || typeof row.edit_id !== "string" || typeof row.edited_at !== "string") return null;
  const timestamp = Date.parse(row.edited_at);
  if (!Number.isFinite(timestamp)) return null;
  return { minutes: row.minutes, editId: row.edit_id, editedAt: new Date(timestamp).toISOString() };
}

export async function pushFeedingInterval(db: BebeStatDatabase, client: SupabaseClient, interval: BabyFeedingInterval) {
  const edit = interval.pending;
  if (!edit) return;
  const key: [string, FeedingIntervalKind] = [interval.babyId, interval.kind];
  const current = await db.feedingIntervals.get(key);
  if (current?.scopeId !== interval.scopeId || current.pending?.editId !== edit.editId) return;

  const validMinutes = edit.initializeOnly ? isStoredFeedingIntervalMinutes(edit.minutes) : isFeedingIntervalMinutes(edit.minutes);
  let outcome: unknown = "INVALID";
  let saved: FeedingIntervalEdit | null = null;
  if (validMinutes) {
    const { data, error } = await client.rpc("set_baby_feeding_interval", {
      p_family_id: interval.scopeId, p_baby_id: interval.babyId, p_kind: interval.kind,
      p_minutes: edit.minutes, p_edited_at: edit.editedAt, p_edit_id: edit.editId, p_initialize_only: edit.initializeOnly,
    });
    if (error && !(error.code === "42501" && error.message === "FAMILY_ACCESS_DENIED")) throw error;
    outcome = error ? "INVALID" : data?.outcome;
    if (outcome === "SAVED") saved = storedInterval(data?.interval);
    if (!saved && outcome !== "MISSING" && outcome !== "INVALID") throw new Error("FEEDING_INTERVAL_RESPONSE_INVALID");
  }

  await db.transaction("rw", db.feedingIntervals, async () => {
    const latest = await db.feedingIntervals.get(key);
    if (latest?.scopeId !== interval.scopeId || latest.pending?.editId !== edit.editId) return;
    if (outcome === "MISSING") {
      await db.feedingIntervals.delete(key);
    } else {
      await db.feedingIntervals.put({ ...latest, pending: null, saved: saved ?? latest.saved, saveFailed: outcome === "INVALID" });
    }
  });
}

export async function applyFeedingIntervals(db: BebeStatDatabase, scopeId: string, babyId: string, rows: unknown) {
  if (!Array.isArray(rows)) return;
  for (const row of rows) {
    if (row?.kind !== "BREAST_MILK" && row?.kind !== "FORMULA") continue;
    const saved = storedInterval(row);
    if (!saved) continue;
    const current = await db.feedingIntervals.get([babyId, row.kind]);
    if (current?.pending || (current && current.scopeId !== scopeId)) continue;
    if (current?.saved && (current.saved.editedAt > saved.editedAt
      || (current.saved.editedAt === saved.editedAt && current.saved.editId >= saved.editId))) continue;
    await db.feedingIntervals.put({ scopeId, babyId, kind: row.kind, saved, pending: null, saveFailed: current?.saveFailed });
  }
}
