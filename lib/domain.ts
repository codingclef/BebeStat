export const LOCAL_SCOPE_ID = "local-family";

export type Locale = "ko" | "ja";
export type FamilyRole = "owner" | "parent";
export type FamilyRecorder = { userId: string; role: FamilyRole };
export type FeedingMethod = "BREAST" | "BOTTLE";
export type MilkType = "FORMULA" | "EXPRESSED_BREAST_MILK";
export type FeedingSide = "LEFT" | "RIGHT";
export type CareEventType = "FEEDING" | "DIAPER" | "SLEEP" | "MEASUREMENT" | "OBSERVATION" | ExtraRecord["kind"];
export type SleepKind = "NAP" | "NIGHT";
export type ExtraRecord =
  | { kind: "GROWTH"; heightMm: number | null; weightG: number | null }
  | { kind: "SUPPLEMENT" | "SOLID_FOOD"; name: string };

export type SupplementPreset = {
  id: string;
  scopeId: string;
  babyId: string;
  name: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

export type MeasurementKind = "WEIGHT" | "TEMPERATURE";
export type MeasurementUnit = "G" | "CELSIUS";
export type ObservationCode = "ALERTNESS" | "FEEDING_BEHAVIOR" | "VOMITING" | "SKIN" | "BREATHING" | "RASH" | "OTHER" | "RECORDING_INCOMPLETE";
export type DiaperAmount = "SMALL" | "MEDIUM" | "LARGE";
export type StoolColor = "MECONIUM_BLACK" | "DARK_GREEN" | "GREEN" | "YELLOW" | "BROWN" | "RED" | "PALE_WHITE" | "OTHER" | "UNKNOWN";
export type StoolConsistency = "WATERY" | "LOOSE" | "SOFT" | "FORMED" | "HARD" | "UNKNOWN";

export type BabySex = "MALE" | "FEMALE";

export function isBabySex(value: unknown): value is BabySex {
  return value === "MALE" || value === "FEMALE";
}

export type Baby = {
  id: string;
  scopeId: string;
  displayName: string;
  birthDate: string;
  birthTime: string | null;
  birthTimezone: string;
  sex?: BabySex | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};

export type FeedingIntervalKind = "BREAST_MILK" | "FORMULA";
export type FeedingIntervalChange = (minutes: number, revision: string | null) => number;
export type FeedingIntervalChanges = Partial<Record<FeedingIntervalKind, number | FeedingIntervalChange>>;

export type FeedingIntervalEdit = { minutes: number; editedAt: string; editId: string };

export type BabyFeedingInterval = {
  scopeId: string;
  babyId: string;
  kind: FeedingIntervalKind;
  saved: FeedingIntervalEdit | null;
  pending: (FeedingIntervalEdit & { initializeOnly: boolean }) | null;
  saveFailed?: boolean;
};

export type SyncStatus = "IDLE" | "SYNCING" | "OFFLINE" | "ERROR";

export type LocalSyncState = {
  scopeId: string;
  status: SyncStatus;
  lastPulledUpdatedAt: string | null;
  lastPulledId: string | null;
  extraPulledSequence?: string;
  extraPulledSequenceV2?: string;
  lastSuccessfulSyncAt: string | null;
  lastAttemptedAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  nextAutomaticSyncAt: string | null;
  serverClockOffsetMs?: number;
  serverClockCheckedAt?: string | null;
};

export type LocalConflict = {
  id: string;
  scopeId: string;
  entityId: string;
  entityType: LocalMutation["entityType"];
  localPayload: unknown;
  remotePayload: unknown;
  createdAt: string;
  resolvedAt: string | null;
};

export type CareEvent = {
  id: string;
  scopeId: string;
  babyId: string;
  eventType: CareEventType;
  occurredAt: string;
  endedAt: string | null;
  note: string | null;
  extra?: ExtraRecord;
  sleepKind?: SleepKind | null;
  sleepKindEditedAt?: string;
  sleepKindEditId?: string;
  /** Supabase profile UUID. Older local rows can be null until their one-time metadata refresh completes. */
  createdBy?: string | null;
  /** Supabase profile UUID for the most recent edit. */
  updatedBy?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type FeedingDetail = {
  eventId: string;
  method: FeedingMethod;
  milkType: MilkType | null;
  offeredMl: number | null;
  consumedMl: number | null;
  amountKnown: boolean;
  /** Optional elapsed time for a bottle feeding. Breast duration lives in feeding segments. */
  durationSeconds: number | null;
};

export type FeedingSegment = {
  id: string;
  eventId: string;
  side: FeedingSide;
  startedAt: string;
  endedAt: string | null;
  sequence: number;
};

export type DiaperDetail = {
  eventId: string;
  hasUrine: boolean;
  hasStool: boolean;
  urineAmount: DiaperAmount | null;
  stoolAmount: DiaperAmount | null;
  stoolColor: StoolColor | null;
  stoolConsistency: StoolConsistency | null;
};

export type MeasurementDetail = {
  eventId: string;
  kind: MeasurementKind;
  value: number;
  unit: MeasurementUnit;
  measuredAtFacility: boolean | null;
};

export type HealthObservationItem = {
  id: string;
  eventId: string;
  code: ObservationCode;
  value: string;
};

export type ActiveTimer = {
  eventId: string;
  babyId: string;
  activeSide: FeedingSide;
  paused: boolean;
};

export type LocalAppState = {
  scopeId: string;
  activeBabyId: string | null;
  activeTimers: ActiveTimer[];
  deviceId: string;
  updatedAt: string;
};

export type LocalMutation = {
  id: string;
  scopeId: string;
  entityId: string;
  operation: "CREATE" | "UPDATE" | "DELETE" | "RESTORE";
  entityType: "BABY" | "CARE_EVENT" | "SUPPLEMENT_PRESET" | "SOLID_FOOD_PRESET";
  payload: unknown;
  baseVersion: number | null;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  /** Set only for the single migration retry of a quarantined legacy conflict. */
  originConflictId?: string;
};

export type CareSnapshot = {
  babies: Baby[];
  feedingIntervals?: BabyFeedingInterval[];
  activeBabyId: string | null;
  activeTimers: ActiveTimer[];
  events: CareEvent[];
  feedingDetails: FeedingDetail[];
  feedingSegments: FeedingSegment[];
  diaperDetails: DiaperDetail[];
  measurementDetails: MeasurementDetail[];
  healthObservationItems: HealthObservationItem[];
  supplementPresets?: SupplementPreset[];
  solidFoodPresets?: SupplementPreset[];
  blockedPresetIds?: string[];
  blockedExtraEventIds?: string[];
  syncState: LocalSyncState | null;
  pendingCount: number;
  blockedCount: number;
  conflictCount: number;
};

export type CreateBabyInput = {
  displayName: string;
  birthDate: string;
  birthTime?: string | null;
  sex?: BabySex | null;
};

export type UpdateBabyInput = {
  babyId: string;
  displayName: string;
  birthDate: string;
  birthTime?: string | null;
  sex?: BabySex | null;
};

export type RecordBottleInput = {
  babyId: string;
  occurredAt: string;
  consumedMl: number | null;
  amountKnown: boolean;
  offeredMl?: number | null;
  milkType?: MilkType;
  durationSeconds?: number | null;
};

export type RecordDiaperInput = {
  babyId: string;
  occurredAt: string;
  hasUrine: boolean;
  hasStool: boolean;
  urineAmount?: DiaperAmount | null;
  stoolAmount?: DiaperAmount | null;
  stoolColor?: StoolColor | null;
  stoolConsistency?: StoolConsistency | null;
};

export type RecordMeasurementInput = {
  babyId: string;
  occurredAt: string;
  kind: MeasurementKind;
  value: number;
  measuredAtFacility?: boolean | null;
  note?: string | null;
};

export type RecordObservationInput = {
  babyId: string;
  occurredAt: string;
  /** Optional end time for interval observations such as a fixed missing-record window. */
  endedAt?: string | null;
  code: ObservationCode;
  value?: string;
  note?: string | null;
};

export type UpdateEventInput = {
  eventId: string;
  babyId: string;
  occurredAt: string;
  /** Explicit end time for interval records such as sleep. */
  endedAt?: string | null;
  note: string | null;
  sleepKind?: SleepKind | null;
  /** Used only by the explicit revision recovery flow for a soft-deleted row. */
  restoreDeleted?: boolean;
  extra?: ExtraRecord;
  extraPresetId?: string;
  breast?: {
    segments: Array<{ side: FeedingSide; durationSeconds: number }>;
  };
  bottle?: Omit<RecordBottleInput, "babyId" | "occurredAt">;
  diaper?: Omit<RecordDiaperInput, "babyId" | "occurredAt">;
  measurement?: Omit<RecordMeasurementInput, "babyId" | "occurredAt" | "note">;
  observation?: Omit<RecordObservationInput, "babyId" | "occurredAt" | "endedAt" | "note">;
};

export function createUuidV7(timestamp = Date.now()) {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let value = timestamp;
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = value % 256;
    value = Math.floor(value / 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function nowIso() {
  return new Date().toISOString();
}
