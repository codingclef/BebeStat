"use client";

import type { DiaperDetail, FeedingDetail, FeedingSegment, ExtraRecord, LocalConflict, MeasurementDetail, ObservationCode, SleepKind, UpdateEventInput } from "./domain";
import { getBebeStatDatabase } from "./device-database";
import { getSupabaseClient } from "./supabase-client";
import { isExtraEventType, isExtraRecord, isSolidFoodNote } from "./extra-record";
import { extraStorageVersion } from "./extra-storage";
import { isSleepKind } from "./sleep-kind";

type JsonObject = Record<string, unknown>;

export type RevisionReason = "REPLACED" | "STALE_IGNORED";

export type RevisionHistoryRow = {
  id: string;
  entityId: string;
  entityVersion: number;
  editedAt: string;
  reason: RevisionReason;
  payload: unknown;
  createdAt: string;
  expiresAt: string;
};

export type RecoverableRevision = {
  input: UpdateEventInput;
  kind: "BREAST" | "BOTTLE" | "DIAPER" | "SLEEP" | "MEASUREMENT" | "OBSERVATION" | ExtraRecord["kind"];
} | { kind: "SLEEP_KIND"; input: UpdateEventInput & { sleepKind: SleepKind | null } };

function object(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function field(value: JsonObject, camel: string, snake = camel) {
  return value[camel] ?? value[snake];
}

function nullableString(value: unknown) {
  return value === null || value === undefined || value === "" ? null : String(value);
}

function nullableNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function requiredString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function revisionToUpdateEventInput(payload: unknown): RecoverableRevision | null {
  const root = object(payload);
  const event = object(root?.event);
  if (!root || !event) return null;

  const eventId = requiredString(field(event, "id"));
  const babyId = requiredString(field(event, "babyId", "baby_id"));
  const eventType = requiredString(field(event, "eventType", "event_type"));
  const occurredAt = requiredString(field(event, "occurredAt", "occurred_at"));
  if (!eventId || !babyId || !occurredAt) return null;

  const base: UpdateEventInput = {
    eventId,
    babyId,
    occurredAt,
    note: nullableString(field(event, "note")),
    restoreDeleted: true,
  };

  if (isExtraEventType(eventType)) {
    const extra = root.extra ?? event.extra;
    if (eventType === "SOLID_FOOD" && !isSolidFoodNote(event.note ?? null)) return null;
    return isExtraRecord(extra, eventType) ? { kind: eventType, input: { ...base, extra } } : null;
  }

  if (eventType === "SLEEP") {
    const hasLocalKind = Object.hasOwn(event, "sleepKind");
    const storedKind = hasLocalKind ? event.sleepKind : event.sleep_kind;
    const sleepKind = storedKind === null && !hasLocalKind && root.sleepKindOnly !== true && !event.sleep_kind_edit_id
      ? undefined : storedKind;
    if (sleepKind !== undefined && sleepKind !== null && !isSleepKind(sleepKind)) return null;
    if (root.sleepKindOnly === true) {
      if (sleepKind === undefined) return null;
      return { kind: "SLEEP_KIND", input: { eventId, babyId, occurredAt, note: null, sleepKind } };
    }
    const endedAt = requiredString(field(event, "endedAt", "ended_at"));
    if (!endedAt) return null;
    return { kind: "SLEEP", input: { ...base, endedAt, ...(sleepKind !== undefined ? { sleepKind } : {}) } };
  }

  if (eventType === "MEASUREMENT") {
    const measurement = object(root.measurement);
    const kind = measurement ? requiredString(field(measurement, "kind")) : null;
    const value = measurement ? nullableNumber(field(measurement, "value")) : null;
    if ((kind !== "WEIGHT" && kind !== "TEMPERATURE") || value === null || value <= 0) return null;
    return { kind: "MEASUREMENT", input: { ...base, measurement: { kind: kind as MeasurementDetail["kind"], value, measuredAtFacility: Boolean(field(measurement!, "measuredAtFacility", "measured_at_facility")) } } };
  }

  if (eventType === "OBSERVATION") {
    const values = Array.isArray(root.observations) ? root.observations : [];
    const observation = object(values[0]);
    const code = observation ? requiredString(field(observation, "code")) : null;
    if (!code) return null;
    return { kind: "OBSERVATION", input: { ...base, observation: { code: code as ObservationCode, value: nullableString(field(observation!, "value")) ?? "PRESENT" } } };
  }

  if (eventType === "DIAPER") {
    const diaper = object(root.diaper);
    if (!diaper) return null;
    const hasUrine = Boolean(field(diaper, "hasUrine", "has_urine"));
    const hasStool = Boolean(field(diaper, "hasStool", "has_stool"));
    if (!hasUrine && !hasStool) return null;
    return {
      kind: "DIAPER",
      input: {
        ...base,
        diaper: {
          hasUrine,
          hasStool,
          urineAmount: nullableString(field(diaper, "urineAmount", "urine_amount")) as DiaperDetail["urineAmount"],
          stoolAmount: nullableString(field(diaper, "stoolAmount", "stool_amount")) as DiaperDetail["stoolAmount"],
          stoolColor: nullableString(field(diaper, "stoolColor", "stool_color")) as DiaperDetail["stoolColor"],
          stoolConsistency: nullableString(field(diaper, "stoolConsistency", "stool_consistency")) as DiaperDetail["stoolConsistency"],
        },
      },
    };
  }

  if (eventType !== "FEEDING") return null;
  const feeding = object(root.feeding);
  if (!feeding) return null;
  const method = requiredString(field(feeding, "method"));
  if (method === "BOTTLE") {
    const amountKnown = Boolean(field(feeding, "amountKnown", "amount_known"));
    return {
      kind: "BOTTLE",
      input: {
        ...base,
        bottle: {
          amountKnown,
          consumedMl: amountKnown ? nullableNumber(field(feeding, "consumedMl", "consumed_ml")) : null,
          offeredMl: nullableNumber(field(feeding, "offeredMl", "offered_ml")),
          milkType: (nullableString(field(feeding, "milkType", "milk_type")) ?? "FORMULA") as NonNullable<FeedingDetail["milkType"]>,
          durationSeconds: nullableNumber(field(feeding, "durationSeconds", "duration_seconds")),
        },
      },
    };
  }
  if (method !== "BREAST") return null;

  const segments = Array.isArray(root.segments) ? root.segments : [];
  const breastSegments = segments.map((value) => object(value)).filter((value): value is JsonObject => Boolean(value)).map((segment) => {
    const side = requiredString(field(segment, "side"));
    const startedAt = requiredString(field(segment, "startedAt", "started_at"));
    const endedAt = requiredString(field(segment, "endedAt", "ended_at"));
    if ((side !== "LEFT" && side !== "RIGHT") || !startedAt || !endedAt) return null;
    const durationSeconds = Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
    return { side: side as FeedingSegment["side"], durationSeconds };
  }).filter((segment): segment is { side: FeedingSegment["side"]; durationSeconds: number } => Boolean(segment));
  if (breastSegments.length === 0) return null;
  return { kind: "BREAST", input: { ...base, breast: { segments: breastSegments } } };
}

export async function loadRevisionHistory(scopeId: string, requestedLimit = 30): Promise<RevisionHistoryRow[]> {
  const client = await getSupabaseClient();
  if (!client) throw new Error("Supabase 연결 설정이 없어요");
  const limit = Math.min(30, Math.max(1, Math.floor(requestedLimit)));
  const storageVersion = await extraStorageVersion(scopeId);
  const { data, error } = await client.rpc(storageVersion >= 9 ? "list_care_revisions_v2" : "list_care_revisions", {
    p_family_id: scopeId, p_limit: limit,
  });
  if (error) throw error;
  return (data as JsonObject[] ?? []).map((row) => ({
    id: String(row.id),
    entityId: String(row.entity_id),
    entityVersion: Number(row.entity_version),
    editedAt: String(row.edited_at),
    reason: row.reason as RevisionReason,
    payload: row.payload,
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
  }));
}

export async function loadUnresolvedConflicts(scopeId: string): Promise<LocalConflict[]> {
  return (await getBebeStatDatabase()).localConflicts.where("scopeId").equals(scopeId)
    .filter((conflict) => !conflict.resolvedAt)
    .limit(20)
    .toArray();
}
