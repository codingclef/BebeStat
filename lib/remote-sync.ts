"use client";

import { useCallback, useEffect, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActiveTimer, Baby, CareEvent, DiaperDetail, FeedingDetail, FeedingSegment, LocalMutation } from "./domain";
import { createUuidV7, nowIso } from "./domain";
import { getHaruwaDatabase, type HaruwaDatabase } from "./local-db";
import { getSupabaseClient } from "./supabase-client";

type RemoteRow = Record<string, unknown>;

function remoteBaby(row: RemoteRow): Baby {
  return {
    id: String(row.id),
    scopeId: String(row.family_id),
    displayName: String(row.display_name),
    birthDate: String(row.birth_date),
    birthTime: row.birth_time ? String(row.birth_time).slice(0, 5) : null,
    birthTimezone: String(row.birth_timezone),
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
  };
}

function remoteEvent(row: RemoteRow, scopeId: string): CareEvent {
  return {
    id: String(row.id),
    scopeId,
    babyId: String(row.baby_id),
    eventType: row.event_type as CareEvent["eventType"],
    occurredAt: String(row.occurred_at),
    endedAt: row.ended_at ? String(row.ended_at) : null,
    note: row.note ? String(row.note) : null,
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  };
}

function one<T extends RemoteRow>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  return value && typeof value === "object" ? value as T : null;
}

function many<T extends RemoteRow>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

async function markSyncState(db: HaruwaDatabase, scopeId: string, patch: Partial<NonNullable<Awaited<ReturnType<typeof db.syncStates.get>>>>) {
  const current = await db.syncStates.get(scopeId);
  await db.syncStates.put({
    scopeId,
    status: "IDLE",
    lastPulledUpdatedAt: null,
    lastPulledId: null,
    lastSuccessfulSyncAt: null,
    lastAttemptedAt: null,
    lastError: null,
    ...current,
    ...patch,
  });
}

async function currentCarePayload(db: HaruwaDatabase, event: CareEvent) {
  const [feeding, segments, diaper, state] = await Promise.all([
    db.feedingDetails.get(event.id),
    db.feedingSegments.where("eventId").equals(event.id).sortBy("sequence"),
    db.diaperDetails.get(event.id),
    db.appState.get(event.scopeId),
  ]);
  return { event, feeding: feeding ?? null, segments, diaper: diaper ?? null, deviceId: state?.deviceId };
}

async function registerConflict(db: HaruwaDatabase, scopeId: string, mutation: LocalMutation, remotePayload: unknown) {
  const duplicate = await db.localConflicts.where("scopeId").equals(scopeId)
    .filter((item) => item.entityId === mutation.entityId && !item.resolvedAt).first();
  if (duplicate) return;
  await db.localConflicts.add({
    id: createUuidV7(),
    scopeId,
    entityId: mutation.entityId,
    entityType: mutation.entityType,
    localPayload: mutation.payload,
    remotePayload,
    createdAt: nowIso(),
    resolvedAt: null,
  });
}

async function fetchRemoteEntity(client: SupabaseClient, mutation: LocalMutation) {
  const table = mutation.entityType === "BABY" ? "babies" : "care_events";
  const { data } = await client.from(table).select("*").eq("id", mutation.entityId).maybeSingle();
  return data;
}

async function pushMutations(db: HaruwaDatabase, client: SupabaseClient, scopeId: string) {
  const mutations = await db.localMutations.where("scopeId").equals(scopeId).sortBy("createdAt");
  const groups = new Map<string, LocalMutation[]>();
  for (const item of mutations) groups.set(`${item.entityType}:${item.entityId}`, [...(groups.get(`${item.entityType}:${item.entityId}`) ?? []), item]);

  for (const group of groups.values()) {
    const first = group[0];
    try {
      if (first.entityType === "BABY") {
        const baby = await db.babies.get(first.entityId);
        if (!baby) continue;
        const { error } = await client.rpc("sync_baby", { p_baby: baby, p_expected_version: first.baseVersion });
        if (error) throw error;
      } else {
        const event = await db.careEvents.get(first.entityId);
        if (!event) continue;
        const payload = await currentCarePayload(db, event);
        if (!payload.deviceId) throw new Error("동기화할 기기 ID가 없어요");
        const { error } = await client.rpc("sync_care_event", { p_payload: payload, p_expected_version: first.baseVersion });
        if (error) throw error;
      }
      await db.localMutations.bulkDelete(group.map((item) => item.id));
    } catch (cause) {
      const error = cause as { code?: string; message?: string };
      const message = error.message ?? "원격 저장에 실패했어요";
      await db.localMutations.bulkPut(group.map((item) => ({ ...item, attempts: item.attempts + 1, lastError: message })));
      if (error.code === "40001" || message.includes("VERSION_CONFLICT")) {
        await registerConflict(db, scopeId, first, await fetchRemoteEntity(client, first));
        await db.localMutations.bulkDelete(group.map((item) => item.id));
        continue;
      }
      throw cause;
    }
  }
}

async function applyRemoteEvent(db: HaruwaDatabase, scopeId: string, row: RemoteRow) {
  const event = remoteEvent(row, scopeId);
  const hasPending = await db.localMutations.where("entityId").equals(event.id).count();
  if (hasPending > 0) return;
  const feedingRow = one<RemoteRow>(row.feeding_details);
  const diaperRow = one<RemoteRow>(row.diaper_details);
  const segmentRows = many<RemoteRow>(row.feeding_segments).sort((left, right) => Number(left.sequence) - Number(right.sequence));
  const feeding: FeedingDetail | null = feedingRow ? {
    eventId: event.id,
    method: feedingRow.method as FeedingDetail["method"],
    milkType: feedingRow.milk_type ? feedingRow.milk_type as FeedingDetail["milkType"] : null,
    offeredMl: feedingRow.offered_ml === null ? null : Number(feedingRow.offered_ml),
    consumedMl: feedingRow.consumed_ml === null ? null : Number(feedingRow.consumed_ml),
    amountKnown: Boolean(feedingRow.amount_known),
  } : null;
  const diaper: DiaperDetail | null = diaperRow ? {
    eventId: event.id,
    hasUrine: Boolean(diaperRow.has_urine),
    hasStool: Boolean(diaperRow.has_stool),
    urineAmount: diaperRow.urine_amount ? diaperRow.urine_amount as DiaperDetail["urineAmount"] : null,
    stoolAmount: diaperRow.stool_amount ? diaperRow.stool_amount as DiaperDetail["stoolAmount"] : null,
    stoolColor: diaperRow.stool_color ? diaperRow.stool_color as DiaperDetail["stoolColor"] : null,
    stoolConsistency: diaperRow.stool_consistency ? diaperRow.stool_consistency as DiaperDetail["stoolConsistency"] : null,
  } : null;
  const segments: FeedingSegment[] = segmentRows.map((segment) => ({
    id: String(segment.id), eventId: event.id, side: segment.side as FeedingSegment["side"],
    startedAt: String(segment.started_at), endedAt: segment.ended_at ? String(segment.ended_at) : null, sequence: Number(segment.sequence),
  }));

  await db.transaction("rw", [db.careEvents, db.feedingDetails, db.feedingSegments, db.diaperDetails, db.appState], async () => {
    await db.careEvents.put(event);
    if (feeding) await db.feedingDetails.put(feeding); else await db.feedingDetails.delete(event.id);
    if (diaper) await db.diaperDetails.put(diaper); else await db.diaperDetails.delete(event.id);
    const oldSegmentIds = (await db.feedingSegments.where("eventId").equals(event.id).toArray()).map((segment) => segment.id);
    if (oldSegmentIds.length > 0) await db.feedingSegments.bulkDelete(oldSegmentIds);
    if (segments.length > 0) await db.feedingSegments.bulkPut(segments);
    const state = await db.appState.get(scopeId);
    if (!state) return;
    const withoutEvent = state.activeTimers.filter((timer) => timer.eventId !== event.id);
    let activeTimers: ActiveTimer[] = withoutEvent;
    if (!event.deletedAt && event.eventType === "FEEDING" && feeding?.method === "BREAST" && !event.endedAt && segments.length > 0) {
      const last = segments.at(-1)!;
      activeTimers = [...withoutEvent, { eventId: event.id, babyId: event.babyId, activeSide: last.side, paused: Boolean(last.endedAt) }];
    }
    await db.appState.put({ ...state, activeTimers, updatedAt: nowIso() });
  });
}

async function pullChanges(db: HaruwaDatabase, client: SupabaseClient, scopeId: string) {
  const { data: babyRows, error: babyError } = await client.from("babies").select("*").eq("family_id", scopeId).order("updated_at").order("id");
  if (babyError) throw babyError;
  for (const row of babyRows ?? []) {
    const baby = remoteBaby(row as RemoteRow);
    if (await db.localMutations.where("entityId").equals(baby.id).count() === 0) await db.babies.put(baby);
  }
  const babyIds = (babyRows ?? []).map((row) => String(row.id));
  if (babyIds.length === 0) return;
  const state = await db.syncStates.get(scopeId);
  const cursorAt = state?.lastPulledUpdatedAt ?? "1970-01-01T00:00:00.000Z";
  const { data: eventRows, error: eventError } = await client.from("care_events")
    .select("*, feeding_details(*), feeding_segments(*), diaper_details(*)")
    .in("baby_id", babyIds).gte("updated_at", cursorAt).order("updated_at").order("id").limit(1000);
  if (eventError) throw eventError;
  const filtered = (eventRows ?? []).filter((row) => {
    const updatedAt = String(row.updated_at);
    return updatedAt > cursorAt || (updatedAt === cursorAt && String(row.id) > (state?.lastPulledId ?? ""));
  });
  for (const row of filtered) await applyRemoteEvent(db, scopeId, row as RemoteRow);
  const last = filtered.at(-1);
  if (last) await markSyncState(db, scopeId, { lastPulledUpdatedAt: String(last.updated_at), lastPulledId: String(last.id) });
}

export async function synchronizeScope(db: HaruwaDatabase, client: SupabaseClient, scopeId: string) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    await markSyncState(db, scopeId, { status: "OFFLINE", lastAttemptedAt: nowIso(), lastError: null });
    return;
  }
  await markSyncState(db, scopeId, { status: "SYNCING", lastAttemptedAt: nowIso(), lastError: null });
  try {
    await pushMutations(db, client, scopeId);
    await pullChanges(db, client, scopeId);
    await markSyncState(db, scopeId, { status: "IDLE", lastSuccessfulSyncAt: nowIso(), lastError: null });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "동기화에 실패했어요";
    await markSyncState(db, scopeId, { status: "ERROR", lastError: message });
    throw cause;
  }
}

export function useRemoteSync(scopeId: string | null) {
  const running = useRef<Promise<void> | null>(null);
  const syncNow = useCallback(() => {
    const client = getSupabaseClient();
    if (!scopeId || !client) return Promise.resolve();
    running.current ??= synchronizeScope(getHaruwaDatabase(), client, scopeId).finally(() => { running.current = null; });
    return running.current;
  }, [scopeId]);

  useEffect(() => {
    if (!scopeId) return;
    void syncNow().catch(() => undefined);
    const online = () => { void syncNow().catch(() => undefined); };
    const visible = () => { if (document.visibilityState === "visible") void syncNow().catch(() => undefined); };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [scopeId, syncNow]);

  return syncNow;
}
