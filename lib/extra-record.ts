import type { CareEvent, ExtraRecord, LocalMutation, SupplementPreset } from "./domain";
import { isMeasurementValueValid, LOCAL_VALIDATION_ERROR_PREFIX } from "./measurement-validation";

export const SUPPLEMENT_NAME_MAX = 40;
export const DUPLICATE_SUPPLEMENT_NAME = "SUPPLEMENT_NAME_TAKEN";
export const SOLID_FOOD_NOTE_MAX = 2_000;
const POSTGRES_REJECTED_TEXT = /[\u0000\uD800-\uDFFF]/u;

export function isExtraEventType(kind: unknown): kind is ExtraRecord["kind"] {
  return kind === "GROWTH" || kind === "SUPPLEMENT" || kind === "SOLID_FOOD";
}

export function cleanSupplementName(name: string) {
  return name.trim().normalize("NFC");
}

export function isSupplementName(name: unknown): name is string {
  return typeof name === "string" && name === cleanSupplementName(name)
    && name.length > 0 && [...name].length <= SUPPLEMENT_NAME_MAX && !POSTGRES_REJECTED_TEXT.test(name);
}

export function isExtraRecord(value: unknown, kind: CareEvent["eventType"]): value is ExtraRecord {
  if (!value || typeof value !== "object" || !("kind" in value) || value.kind !== kind) return false;
  if (value.kind === "SUPPLEMENT" || value.kind === "SOLID_FOOD") return "name" in value && isSupplementName(value.name);
  if (value.kind !== "GROWTH" || !("heightMm" in value) || !("weightG" in value)) return false;
  const { heightMm, weightG } = value;
  return (heightMm !== null || weightG !== null)
    && (heightMm === null || (typeof heightMm === "number" && Number.isInteger(heightMm) && heightMm >= 100 && heightMm <= 2500))
    && (weightG === null || (typeof weightG === "number" && isMeasurementValueValid("WEIGHT", weightG)));
}

export function isSolidFoodNote(note: unknown): note is string | null {
  return note === null || (typeof note === "string" && note.length <= SOLID_FOOD_NOTE_MAX
    && !POSTGRES_REJECTED_TEXT.test(note));
}

export function latestExtraEdit<T extends LocalMutation>(edits: readonly T[]) {
  return edits.reduce<T | undefined>((latest, edit) => {
    if (!latest) return edit;
    const version = (edit.baseVersion ?? 0) - (latest.baseVersion ?? 0);
    return version > 0 || (version === 0 && (edit.createdAt > latest.createdAt
      || (edit.createdAt === latest.createdAt && edit.id > latest.id))) ? edit : latest;
  }, undefined);
}

export function nextExtraEditTime(candidate: string, previous: string) {
  const previousMs = Date.parse(previous);
  return previousMs >= Date.parse(candidate) ? new Date(previousMs + 1).toISOString() : candidate;
}

export function blockedPresetDraft(edit: LocalMutation | undefined): SupplementPreset | undefined {
  if ((edit?.entityType !== "SUPPLEMENT_PRESET" && edit?.entityType !== "SOLID_FOOD_PRESET")
    || edit.lastError !== LOCAL_VALIDATION_ERROR_PREFIX + DUPLICATE_SUPPLEMENT_NAME) return undefined;
  return edit.payload as SupplementPreset;
}

export function blockedExtraEventDraft(edit: LocalMutation | undefined): CareEvent | undefined {
  if (edit?.entityType !== "CARE_EVENT" || !edit.lastError?.startsWith(LOCAL_VALIDATION_ERROR_PREFIX)) return undefined;
  const event = (edit.payload as { event?: CareEvent } | null)?.event;
  return event && isExtraEventType(event.eventType) ? event : undefined;
}
