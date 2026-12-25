"use client";

import { useCallback, useEffect, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActiveTimer, Baby, CareEvent, DiaperDetail, FeedingDetail, FeedingSegment, HealthObservationItem, LocalConflict, LocalMutation, MeasurementDetail, SleepKind, SupplementPreset } from "./domain";
import { createUuidV7, isBabySex, nowIso } from "./domain";
import { CareRepository, clearRejectedPresetsForArchivedBaby } from "./care-repository";
import { findCareValidationIssue } from "./care-validation";
import { getBebeStatDatabase } from "./device-database";
import type { BebeStatDatabase } from "./local-db";
import { LOCAL_VALIDATION_ERROR_PREFIX } from "./measurement-validation";
import { getSupabaseClient } from "./supabase-client";
import { extraStorageVersion, type ExtraStorageVersion } from "./extra-storage";
import { DUPLICATE_SUPPLEMENT_NAME, isExtraRecord, isSolidFoodNote, isSupplementName, latestExtraEdit } from "./extra-record";
import { hasValidSleepKind, isSleepKind } from "./sleep-kind";
import { applyFeedingIntervals, pushFeedingInterval } from "./feeding-interval-sync";

type RemoteRow = Record<string, unknown>;
type SleepKindEdit = { kind: SleepKind | null; editedAt: string; id: string };

export const MAX_MUTATION_GROUPS_PER_SYNC = 25;
export const MANUAL_SYNC_MIN_INTERVAL_MS = 10_000;
export const AUTOMATIC_SYNC_INTERVAL_MS = 30_000;
const AUTOMATIC_SYNC_BACKOFF_MS = [30_000, 120_000, 300_000, 900_000, 1_800_000] as const;

export function automaticSyncBackoffMs(consecutiveFailures: number) {
  const index = Math.min(Math.max(consecutiveFailures, 1), AUTOMATIC_SYNC_BACKOFF_MS.length) - 1;
  return AUTOMATIC_SYNC_BACKOFF_MS[index];
}

export async function synchronizeRestoredBacklog(syncPass: () => Promise<void>) {
  // A restore can contain hundreds of entities. Run one bounded pass now and
  // let the normal visible polling cadence resume the remaining queue.
  await syncPass();
}

function remoteBaby(row: RemoteRow): Baby {
  return {
    id: String(row.id),
    scopeId: String(row.family_id),
    displayName: String(row.display_name),
    birthDate: String(row.birth_date),
    birthTime: row.birth_time ? String(row.birth_time).slice(0, 5) : null,
    birthTimezone: String(row.birth_timezone),
    sex: isBabySex(row.sex) ? row.sex : null,
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.client_edited_at ?? row.updated_at),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
  };
}

function remoteEvent(row: RemoteRow, scopeId: string): CareEvent {
  const sleepKind = isSleepKind(row.sleep_kind) ? row.sleep_kind : null;
  const retainSleepKind = row.event_type === "SLEEP" && (sleepKind !== null || typeof row.sleep_kind_edit_id === "string");
  return {
    id: String(row.id),
    scopeId,
    babyId: String(row.baby_id),
    eventType: row.event_type as CareEvent["eventType"],
    occurredAt: String(row.occurred_at),
    endedAt: row.ended_at ? String(row.ended_at) : null,
    note: row.note ? String(row.note) : null,
    ...(retainSleepKind ? {
      sleepKind,
      sleepKindEditedAt: typeof row.sleep_kind_edited_at === "string" ? row.sleep_kind_edited_at : undefined,
      sleepKindEditId: typeof row.sleep_kind_edit_id === "string" ? row.sleep_kind_edit_id : undefined,
    } : {}),
    createdBy: row.created_by ? String(row.created_by) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.client_edited_at ?? row.updated_at),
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

async function markSyncState(db: BebeStatDatabase, scopeId: string, patch: Partial<NonNullable<Awaited<ReturnType<typeof db.syncStates.get>>>>) {
  const current = await db.syncStates.get(scopeId);
  await db.syncStates.put({
    scopeId,
    status: "IDLE",
    lastPulledUpdatedAt: null,
    lastPulledId: null,
    lastSuccessfulSyncAt: null,
    lastAttemptedAt: null,
    lastError: null,
    consecutiveFailures: 0,
    nextAutomaticSyncAt: null,
    ...current,
    ...patch,
  });
}

async function currentCarePayload(db: BebeStatDatabase, event: CareEvent) {
  const [feeding, segments, diaper, measurement, observations, state] = await Promise.all([
    db.feedingDetails.get(event.id),
    db.feedingSegments.where("eventId").equals(event.id).sortBy("sequence"),
    db.diaperDetails.get(event.id),
    db.measurementDetails.get(event.id),
    db.healthObservationItems.where("eventId").equals(event.id).toArray(),
    db.appState.get(event.scopeId),
  ]);
  return { event, feeding: feeding ?? null, segments, diaper: diaper ?? null, measurement: measurement ?? null, observations, deviceId: state?.deviceId };
}

async function currentMutationPayload(db: BebeStatDatabase, mutation: LocalMutation) {
  if (mutation.entityType === "BABY") return (await db.babies.get(mutation.entityId)) ?? null;
  const event = await db.careEvents.get(mutation.entityId);
  return event ? currentCarePayload(db, event) : null;
}

async function quarantineConflict(db: BebeStatDatabase, scopeId: string, group: LocalMutation[], localPayload: unknown) {
  return db.transaction("rw", [db.localMutations, db.localConflicts], async () => {
    const mutationIds = group.map((item) => item.id);
    const stillPending = (await db.localMutations.bulkGet(mutationIds)).filter((item): item is LocalMutation => Boolean(item));
    if (stillPending.length === 0) return false;

    const existing = await db.localConflicts.where("entityId").equals(group[0].entityId)
      .filter((item) => item.scopeId === scopeId && !item.resolvedAt).first();
    const conflict: LocalConflict = existing
      ? { ...existing, localPayload }
      : {
          id: createUuidV7(),
          scopeId,
          entityId: group[0].entityId,
          entityType: group[0].entityType,
          localPayload,
          remotePayload: null,
          createdAt: nowIso(),
          resolvedAt: null,
        };
    await db.localConflicts.put(conflict);
    await db.localMutations.bulkDelete(stillPending.map((item) => item.id));
    return true;
  });
}

export async function releaseQuarantinedConflicts(db: BebeStatDatabase, scopeId: string) {
  const conflicts = await db.localConflicts.where("scopeId").equals(scopeId)
    .filter((item) => !item.resolvedAt).toArray();
  if (conflicts.length === 0) return;

  await db.transaction("rw", [db.babies, db.careEvents, db.localMutations, db.localConflicts], async () => {
    for (const conflict of conflicts) {
      const pending = await db.localMutations.where("entityId").equals(conflict.entityId)
        .filter((item) => item.scopeId === scopeId && item.entityType === conflict.entityType).first();
      if (!pending) {
        const entity = conflict.entityType === "BABY"
          ? await db.babies.get(conflict.entityId)
          : await db.careEvents.get(conflict.entityId);
        if (entity) {
          const deleted = "archivedAt" in entity ? Boolean(entity.archivedAt) : Boolean(entity.deletedAt);
          await db.localMutations.add({
            id: createUuidV7(),
            scopeId,
            entityId: conflict.entityId,
            operation: deleted ? "DELETE" : "UPDATE",
            entityType: conflict.entityType,
            payload: conflict.localPayload,
            baseVersion: Math.max(0, entity.version - 1),
            createdAt: nowIso(),
            attempts: 0,
            lastError: null,
            originConflictId: conflict.id,
          });
        }
      }
      await db.localConflicts.put({ ...conflict, resolvedAt: nowIso() });
    }
  });
}

async function markMutationFailure(db: BebeStatDatabase, group: LocalMutation[], message: string) {
  await db.transaction("rw", db.localMutations, async () => {
    const current = (await db.localMutations.bulkGet(group.map((item) => item.id)))
      .filter((item): item is LocalMutation => Boolean(item));
    if (current.length === 0) return;
    await db.localMutations.bulkPut(current.map((item) => ({ ...item, attempts: item.attempts + 1, lastError: message })));
  });
}

async function markMutationBlocked(db: BebeStatDatabase, group: LocalMutation[], message: string) {
  await db.transaction("rw", db.localMutations, async () => {
    const current = (await db.localMutations.bulkGet(group.map((item) => item.id)))
      .filter((item): item is LocalMutation => Boolean(item));
    const lastError = `${LOCAL_VALIDATION_ERROR_PREFIX}${message}`;
    const changed = current.filter((item) => item.lastError !== lastError);
    if (changed.length > 0) await db.localMutations.bulkPut(changed.map((item) => ({ ...item, lastError })));
  });
}

function localPayloadValidationError(payload: Awaited<ReturnType<typeof currentCarePayload>>) {
  return findCareValidationIssue(payload)?.code ?? null;
}

function isVersionConflict(error: { code?: string; message?: string }) {
  return error.code === "40001" || error.code === "55000"
    || error.message?.includes("VERSION_CONFLICT") || error.message?.includes("SYNC_CONFLICT");
}

function terminalExtra(edit: LocalMutation | undefined) {
  return Boolean(edit?.lastError?.startsWith(LOCAL_VALIDATION_ERROR_PREFIX));
}

function remotePreset(row: RemoteRow, scopeId: string): SupplementPreset {
  if (!isSupplementName(row.name)) throw new Error("SUPPLEMENT_NAME_INVALID");
  return {
    id: String(row.id), scopeId, babyId: String(row.baby_id), name: row.name, version: Number(row.version),
    updatedAt: String(row.client_edited_at), createdAt: String(row.created_at),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
  };
}

async function pushExtraMutation(db: BebeStatDatabase, client: SupabaseClient, group: LocalMutation[], solidFood: boolean) {
  const { events, mutations, presets } = db.extraRecordStores(solidFood);
  const latest = latestExtraEdit(group)!;
  const payload = await db.transaction("r", [mutations, events, presets, db.appState], async () => {
    const current = await mutations.where("entityId").equals(latest.entityId).primaryKeys();
    if (current.length !== group.length || group.some((edit) => !current.includes(edit.id))) return null;
    if (latest.entityType === "SUPPLEMENT_PRESET" || latest.entityType === "SOLID_FOOD_PRESET") {
      return { preset: await presets.get(latest.entityId) };
    }
    const [event, state] = await Promise.all([events.get(latest.entityId), db.appState.get(latest.scopeId)]);
    return { event, deviceId: state?.deviceId };
  });
  if (!payload) return;
  const ids = group.map(({ id }) => id);
  let blockingError: string | null = null;
  let acceptedPreset: SupplementPreset | undefined;
  if ("preset" in payload) {
    if (!payload.preset || !isSupplementName(payload.preset.name)) blockingError = "SUPPLEMENT_NAME_INVALID";
    else {
      const { data, error } = await client.rpc(solidFood ? "sync_solid_food_preset" : "sync_supplement_preset", { p_preset: payload.preset, p_edit_id: latest.id });
      if (error && error.message !== DUPLICATE_SUPPLEMENT_NAME && !["22023", "23514", "42501"].includes(error.code)) throw error;
      blockingError = error?.message ?? null;
      const row = one<RemoteRow>(data);
      if (!error && row) acceptedPreset = remotePreset(row, latest.scopeId);
    }
  } else if (payload.event && payload.deviceId) {
    const issue = findCareValidationIssue({ event: payload.event, feeding: null, diaper: null, segments: [], measurement: null, observations: [] });
    if (issue) blockingError = issue.code;
    else {
      // Old offline drafts can contain text JSONB cannot parse, even on a delete.
      const event = payload.event.deletedAt ? {
        ...payload.event,
        extra: isExtraRecord(payload.event.extra, payload.event.eventType) ? payload.event.extra : undefined,
        note: isSolidFoodNote(payload.event.note) ? payload.event.note : null,
      } : payload.event;
      const { error } = await client.rpc(solidFood ? "sync_extra_care_event_v2" : "sync_extra_care_event", {
        p_payload: { ...payload, event, editId: latest.id },
      });
      if (error && !["22023", "23514", "42501"].includes(error.code)) throw error;
      blockingError = error?.message ?? null;
    }
  } else {
    blockingError = "EXTRA_RECORD_INVALID";
  }
  if (blockingError) {
    await mutations.where("id").anyOf(ids).modify((edit) => {
      edit.lastError = LOCAL_VALIDATION_ERROR_PREFIX + blockingError;
      if (edit.id === latest.id && "event" in payload && payload.event) edit.payload = { event: payload.event };
    });
  } else {
    await db.transaction("rw", [mutations, presets], async () => {
      await mutations.bulkDelete(ids);
      if (acceptedPreset && await mutations.where("entityId").equals(latest.entityId).count() === 0) {
        await presets.put(acceptedPreset);
      }
    });
  }
}

export async function pushMutations(db: BebeStatDatabase, client: SupabaseClient, scopeId: string, storageVersion: ExtraStorageVersion = 10) {
  const [mutations, extras, foods, intervals] = await Promise.all([
    db.localMutations.where("scopeId").equals(scopeId).sortBy("createdAt"),
    storageVersion >= 8 ? db.extraMutations.where("scopeId").equals(scopeId).toArray() : Promise.resolve([]),
    storageVersion >= 9 ? db.solidFoodMutations.where("scopeId").equals(scopeId).toArray() : Promise.resolve([]),
    storageVersion >= 10 ? db.feedingIntervals.where("scopeId").equals(scopeId).filter((interval) => interval.pending !== null).toArray() : Promise.resolve([]),
  ]);
  const groups = new Map<string, LocalMutation[]>();
  const extraIds = new Set([...extras, ...foods].map(({ id }) => id));
  const foodIds = new Set(foods.map(({ id }) => id));
  for (const item of [...mutations, ...extras, ...foods].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
    const source = foodIds.has(item.id) ? "food" : extraIds.has(item.id) ? "extra" : "legacy";
    const key = `${source}:${item.entityType}:${item.entityId}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const eligible = [...groups.values()].filter((group) => !extraIds.has(group[0].id) || !terminalExtra(latestExtraEdit(group)));
  const pendingBabyIds = new Set(mutations.filter((edit) => edit.entityType === "BABY").map((edit) => edit.entityId));
  const jobs = [
    ...eligible.map((group) => ({ group, at: group[0].createdAt, id: group[0].id })),
    ...intervals.flatMap((interval) => {
      const edit = interval.pending;
      return edit && !pendingBabyIds.has(interval.babyId) ? [{ interval, at: edit.editedAt, id: edit.editId }] : [];
    }),
  ].sort((left, right) => left.at.localeCompare(right.at) || left.id.localeCompare(right.id));
  for (const job of jobs.slice(0, MAX_MUTATION_GROUPS_PER_SYNC)) {
    if ("interval" in job) {
      await pushFeedingInterval(db, client, job.interval);
      continue;
    }
    const { group } = job;
    const first = group[0];
    if (extraIds.has(first.id)) {
      const solidFood = foodIds.has(first.id);
      try {
        await pushExtraMutation(db, client, group, solidFood);
      } catch (cause) {
        const message = (cause as { message?: string }).message ?? "원격 저장에 실패했어요";
        await db.extraRecordStores(solidFood).mutations.where("id").anyOf(group.map(({ id }) => id))
          .modify((edit) => { edit.attempts += 1; edit.lastError = message; });
        throw cause;
      }
      continue;
    }
    const localPayload = await currentMutationPayload(db, first);
    if (!localPayload) {
      await db.localMutations.bulkDelete(group.map((item) => item.id));
      continue;
    }
    let conflictPayload: unknown = localPayload;
    try {
      const editId = group.at(-1)?.id ?? first.id;
      if (first.entityType === "BABY") {
        const state = await db.appState.get(scopeId);
        const { sex, ...restBaby } = localPayload as Baby;
        const safeSex = sex === undefined
          ? {}
          : sex === null || isBabySex(sex)
            ? { sex }
            : {};
        const { error } = await client.rpc("sync_baby", {
          p_baby: { ...restBaby, ...safeSex, deviceId: state?.deviceId, editId },
          p_expected_version: first.baseVersion,
        });
        if (error) throw error;
      } else {
        const payload = localPayload as Awaited<ReturnType<typeof currentCarePayload>>;
        const validationError = localPayloadValidationError(payload);
        if (validationError) {
          await markMutationBlocked(db, group, validationError);
          continue;
        }
        if (!payload.deviceId) throw new Error("동기화할 기기 ID가 없어요");
        const feeding = payload.feeding;
        const { sleepKind, sleepKindEditedAt, sleepKindEditId, ...event } = payload.event;
        let rpc = feeding?.method === "BOTTLE" && Object.prototype.hasOwnProperty.call(feeding, "durationSeconds")
          ? "sync_care_event_v3"
          : "sync_care_event_v2";
        const params = { ...payload, event, editId };
        if (event.eventType === "SLEEP") {
          // A newer local write during the read belongs to the next bounded pass.
          const pendingIds = await db.localMutations.where("entityId").equals(first.entityId)
            .filter((item) => item.scopeId === scopeId && item.entityType === "CARE_EVENT").primaryKeys();
          if (pendingIds.length !== group.length || group.some((item) => !pendingIds.includes(item.id))) continue;

          const recordEdits = group.filter((item) => !(item.payload as { sleepKindOnly?: boolean } | null)?.sleepKindOnly);
          const recordEdit = recordEdits.reduce<LocalMutation | undefined>((latest, item) =>
            !latest || (item.baseVersion ?? 0) >= (latest.baseVersion ?? 0) ? item : latest, undefined);
          params.editId = recordEdit?.id ?? editId;
          const createsRecord = recordEdits.some((item) => item.operation === "CREATE");
          const editsCategory = group.some((item) => item.id === sleepKindEditId);
          const savedReplay = (group.find((item) => item.originConflictId)?.payload as { replaySleepKind?: SleepKindEdit } | null)?.replaySleepKind;
          const replay = savedReplay?.id && savedReplay.editedAt && savedReplay.kind !== undefined && hasValidSleepKind({
            ...event, sleepKind: savedReplay.kind, sleepKindEditedAt: savedReplay.editedAt, sleepKindEditId: savedReplay.id,
          }) ? savedReplay : undefined;
          const sleepEdit = sleepKind !== undefined && (createsRecord || editsCategory) && hasValidSleepKind(payload.event)
            ? { kind: sleepKind, editedAt: sleepKindEditedAt ?? event.updatedAt, id: sleepKindEditId ?? params.editId }
            : replay;
          if (!recordEdit && !sleepEdit) {
            await markMutationBlocked(db, group, "SLEEP_KIND_INVALID");
            continue;
          }
          if (sleepEdit) {
            rpc = "sync_care_sleep_event";
            Object.assign(params, { sleepKindEdit: { ...sleepEdit, only: !recordEdit } });
            conflictPayload = { ...payload, sleepKindOnly: !recordEdit, replaySleepKind: sleepEdit };
          }
        }
        const { error } = await client.rpc(rpc, { p_payload: params, p_expected_version: first.baseVersion });
        if (error) throw error;
      }
      await db.localMutations.bulkDelete(group.map((item) => item.id));
    } catch (cause) {
      const error = cause as { code?: string; message?: string };
      const message = error.message ?? "원격 저장에 실패했어요";
      if (isVersionConflict(error)) {
        // A quarantined legacy edit is allowed exactly one migration retry.
        // If an old server still rejects that retry, finish it locally instead
        // of creating a new conflict that the next sync would release again.
        if (group.every((item) => Boolean(item.originConflictId))) {
          await db.localMutations.bulkDelete(group.map((item) => item.id));
          continue;
        }
        await quarantineConflict(db, scopeId, group, conflictPayload);
        continue;
      }
      await markMutationFailure(db, group, message);
      throw cause;
    }
  }
}

async function refreshServerClock(db: BebeStatDatabase, client: SupabaseClient, scopeId: string) {
  const current = await db.syncStates.get(scopeId);
  const lastCheckedAt = current?.serverClockCheckedAt ? new Date(current.serverClockCheckedAt).getTime() : 0;
  if (Date.now() - lastCheckedAt < 21_600_000) return;

  const startedAt = Date.now();
  const { data, error } = await client.rpc("bebestat_server_time");
  const finishedAt = Date.now();
  if (error || typeof data !== "string") return;
  const serverTime = new Date(data).getTime();
  if (!Number.isFinite(serverTime)) return;
  await markSyncState(db, scopeId, {
    serverClockOffsetMs: Math.round(serverTime - ((startedAt + finishedAt) / 2)),
    serverClockCheckedAt: new Date(finishedAt).toISOString(),
  });
}

export async function applyRemoteEvent(db: BebeStatDatabase, scopeId: string, row: RemoteRow) {
  const event = remoteEvent(row, scopeId);
  const feedingRow = one<RemoteRow>(row.feeding_details);
  const diaperRow = one<RemoteRow>(row.diaper_details);
  const measurementRow = one<RemoteRow>(row.measurement_details);
  const observationRows = many<RemoteRow>(row.health_observation_items);
  const segmentRows = many<RemoteRow>(row.feeding_segments).sort((left, right) => Number(left.sequence) - Number(right.sequence));
  const feeding: FeedingDetail | null = feedingRow ? {
    eventId: event.id,
    method: feedingRow.method as FeedingDetail["method"],
    milkType: feedingRow.milk_type ? feedingRow.milk_type as FeedingDetail["milkType"] : null,
    offeredMl: feedingRow.offered_ml === null ? null : Number(feedingRow.offered_ml),
    consumedMl: feedingRow.consumed_ml === null ? null : Number(feedingRow.consumed_ml),
    amountKnown: Boolean(feedingRow.amount_known),
    durationSeconds: feedingRow.duration_seconds === null || feedingRow.duration_seconds === undefined ? null : Number(feedingRow.duration_seconds),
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
  const measurement: MeasurementDetail | null = measurementRow ? {
    eventId: event.id,
    kind: measurementRow.kind as MeasurementDetail["kind"],
    value: Number(measurementRow.value),
    unit: measurementRow.unit as MeasurementDetail["unit"],
    measuredAtFacility: measurementRow.measured_at_facility === null ? null : Boolean(measurementRow.measured_at_facility),
  } : null;
  const observations: HealthObservationItem[] = observationRows.map((item) => ({
    id: String(item.id), eventId: event.id,
    code: item.code as HealthObservationItem["code"], value: String(item.value),
  }));

  return db.transaction("rw", [db.careEvents, db.feedingDetails, db.feedingSegments, db.diaperDetails, db.measurementDetails, db.healthObservationItems, db.appState, db.localMutations], async () => {
    if (await db.localMutations.where("entityId").equals(event.id).count() > 0) return false;
    await db.careEvents.put(event);
    if (feeding) await db.feedingDetails.put(feeding); else await db.feedingDetails.delete(event.id);
    if (diaper) await db.diaperDetails.put(diaper); else await db.diaperDetails.delete(event.id);
    if (measurement) await db.measurementDetails.put(measurement); else await db.measurementDetails.delete(event.id);
    await db.healthObservationItems.where("eventId").equals(event.id).delete();
    if (observations.length > 0) await db.healthObservationItems.bulkPut(observations);
    const oldSegmentIds = (await db.feedingSegments.where("eventId").equals(event.id).toArray()).map((segment) => segment.id);
    if (oldSegmentIds.length > 0) await db.feedingSegments.bulkDelete(oldSegmentIds);
    if (segments.length > 0) await db.feedingSegments.bulkPut(segments);
    const state = await db.appState.get(scopeId);
    if (!state) return true;
    const withoutEvent = state.activeTimers.filter((timer) => timer.eventId !== event.id);
    let activeTimers: ActiveTimer[] = withoutEvent;
    if (!event.deletedAt && event.eventType === "FEEDING" && feeding?.method === "BREAST" && !event.endedAt && segments.length > 0) {
      const last = segments.at(-1)!;
      activeTimers = [...withoutEvent, { eventId: event.id, babyId: event.babyId, activeSide: last.side, paused: Boolean(last.endedAt) }];
    }
    await db.appState.put({ ...state, activeTimers, updatedAt: nowIso() });
    return true;
  });
}

async function applyExtraDelta(db: BebeStatDatabase, scopeId: string, row: RemoteRow, kind: unknown) {
  const solidFood = (kind === "event" ? row.event_type : row.kind) === "SOLID_FOOD";
  const { events, mutations, presets } = db.extraRecordStores(solidFood);
  return db.transaction("rw", [events, presets, mutations], async () => {
    const id = String(row.id);
    const edits = await mutations.where("entityId").equals(id).filter((edit) => edit.scopeId === scopeId).toArray();
    if (edits.length && !terminalExtra(latestExtraEdit(edits))) return false;
    if (kind === "event") {
      const event = remoteEvent(row, scopeId);
      if (!isExtraRecord(row.extra, event.eventType) || (solidFood && !isSolidFoodNote(row.note ?? null))) {
        throw new Error("EXTRA_RECORD_INVALID");
      }
      await events.put({ ...event, extra: row.extra });
    } else if (kind === "preset") {
      await presets.put(remotePreset(row, scopeId));
    } else {
      throw new Error("EXTRA_RECORD_INVALID");
    }
    return true;
  });
}

async function pullChanges(db: BebeStatDatabase, client: SupabaseClient, scopeId: string, storageVersion: ExtraStorageVersion) {
  const columns = storageVersion >= 10 ? "*, baby_feeding_intervals(kind, minutes, edited_at, edit_id)" : "*";
  const { data: babyRows, error: babyError } = await client.from("babies").select(columns).eq("family_id", scopeId).order("updated_at").order("id");
  if (babyError) throw babyError;
  for (const row of many<RemoteRow>(babyRows)) {
    const baby = remoteBaby(row);
    await db.transaction("rw", [db.babies, db.familyChildPhotoCache, db.appState, db.feedingIntervals, db.localMutations, db.extraMutations, db.solidFoodMutations], async () => {
      if (!await db.appState.get(scopeId)) return;
      if (await db.localMutations.where("entityId").equals(baby.id).count() > 0) return;
      await db.babies.put(baby);
      if (baby.archivedAt) {
        await db.familyChildPhotoCache.delete([scopeId, baby.id]);
        await clearRejectedPresetsForArchivedBaby(db, baby);
      }
      if (storageVersion >= 10 && !baby.archivedAt) await applyFeedingIntervals(db, scopeId, baby.id, row.baby_feeding_intervals);
    });
  }
  if (!babyRows?.length || !await db.appState.get(scopeId)) return;
  const state = await db.syncStates.get(scopeId);
  const cursor = storageVersion >= 9 ? "extraPulledSequenceV2" : "extraPulledSequence";
  const { data, error } = await client.rpc(storageVersion >= 9 ? "pull_bebestat_records_v2" : "pull_bebestat_records", {
    p_family_id: scopeId,
    p_updated_at: state?.lastPulledUpdatedAt ?? "1970-01-01T00:00:00.000Z",
    p_event_id: state?.lastPulledId ?? "00000000-0000-0000-0000-000000000000",
    p_extra_sequence: storageVersion >= 8 ? state?.[cursor] ?? "0" : null,
  });
  if (error) throw error;
  const patch: Partial<NonNullable<typeof state>> = {};
  for (const row of many<RemoteRow>(data?.legacy)) {
    if (!await applyRemoteEvent(db, scopeId, row)) break;
    patch.lastPulledUpdatedAt = String(row.updated_at);
    patch.lastPulledId = String(row.id);
  }
  for (const delta of storageVersion >= 8 ? many<RemoteRow>(data?.extras) : []) {
    const row = one<RemoteRow>(delta.row);
    if (!row || !await applyExtraDelta(db, scopeId, row, delta.kind)) break;
    patch[cursor] = String(delta.sequence);
  }
  if (Object.keys(patch).length > 0) await markSyncState(db, scopeId, patch);
}

export async function synchronizeScope(db: BebeStatDatabase, client: SupabaseClient, scopeId: string) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    await markSyncState(db, scopeId, { status: "OFFLINE", lastAttemptedAt: nowIso(), lastError: null });
    return;
  }
  await markSyncState(db, scopeId, { status: "SYNCING", lastAttemptedAt: nowIso(), lastError: null });
  try {
    await refreshServerClock(db, client, scopeId);
    await releaseQuarantinedConflicts(db, scopeId);
    const storageVersion = await extraStorageVersion(scopeId);
    if (storageVersion >= 10) await CareRepository.adoptLocalFeedingIntervals(db, scopeId);
    await pushMutations(db, client, scopeId, storageVersion);
    await pullChanges(db, client, scopeId, storageVersion);
    await markSyncState(db, scopeId, {
      status: "IDLE",
      lastSuccessfulSyncAt: nowIso(),
      lastError: null,
      consecutiveFailures: 0,
      nextAutomaticSyncAt: null,
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "동기화에 실패했어요";
    const current = await db.syncStates.get(scopeId);
    const consecutiveFailures = (current?.consecutiveFailures ?? 0) + 1;
    const nextAutomaticSyncAt = new Date(Date.now() + automaticSyncBackoffMs(consecutiveFailures)).toISOString();
    await markSyncState(db, scopeId, { status: "ERROR", lastError: message, consecutiveFailures, nextAutomaticSyncAt });
    throw cause;
  }
}

export function useRemoteSync(scopeId: string | null) {
  const running = useRef<Promise<void> | null>(null);
  const syncNow = useCallback((options: { manual?: boolean } = {}): Promise<void> => {
    if (!scopeId) return Promise.resolve();
    const activeSync = running.current;
    if (activeSync) return activeSync;

    const synchronize = async () => {
      const client = await getSupabaseClient();
      if (!client) return;
      const db = await getBebeStatDatabase();
      const state = await db.syncStates.get(scopeId);
      const now = Date.now();
      if (options.manual) {
        const lastAttemptedAt = state?.lastAttemptedAt ? new Date(state.lastAttemptedAt).getTime() : 0;
        if (now - lastAttemptedAt < MANUAL_SYNC_MIN_INTERVAL_MS) return;
      } else {
        const nextAutomaticSyncAt = state?.nextAutomaticSyncAt ? new Date(state.nextAutomaticSyncAt).getTime() : 0;
        if (now < nextAutomaticSyncAt) return;
      }
      await synchronizeScope(db, client, scopeId);
    };
    const lockRequest = typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request(`haruwa-sync:${scopeId}`, { mode: "exclusive", ifAvailable: true }, async (lock) => {
          if (lock) await synchronize();
        })
      : synchronize();
    const lockedSync: Promise<void> = lockRequest.then(() => undefined);
    const trackedSync = lockedSync.finally(() => { running.current = null; });
    running.current = trackedSync;
    return trackedSync;
  }, [scopeId]);

  useEffect(() => {
    if (!scopeId) return;
    void syncNow().catch(() => undefined);
    const online = () => { void syncNow().catch(() => undefined); };
    const visible = () => { if (document.visibilityState === "visible") void syncNow().catch(() => undefined); };
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void syncNow().catch(() => undefined);
    }, AUTOMATIC_SYNC_INTERVAL_MS);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [scopeId, syncNow]);

  return syncNow;
}
