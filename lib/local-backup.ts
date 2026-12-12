import type Dexie from "dexie";
import type {
  Baby,
  CareEvent,
  DiaperDetail,
  FeedingDetail,
  FeedingSegment,
  HealthObservationItem,
  LocalAppState,
  LocalConflict,
  LocalMutation,
  LocalSyncState,
  MeasurementDetail,
  ExtraRecord,
  SupplementPreset,
} from "./domain";
import { requireExtraStorage } from "./extra-storage";
import { isExtraEventType, isExtraRecord, isSolidFoodNote, isSupplementName } from "./extra-record";
import { isMeasurementValueValid } from "./measurement-validation";
import { hasValidSleepKind } from "./sleep-kind";
import { isBottleFeedingDurationValid } from "./bottle-duration";
import { createUuidV7 } from "./domain";
import type { BebeStatDatabase } from "./local-db";
import { LOCAL_DATABASE_NAME, readDeviceDatabaseForBackup } from "./device-database";

const BACKUP_FORMAT = "BEBESTAT_LOCAL_BACKUP";
const LEGACY_BACKUP_FORMAT = "HARUWA_LOCAL_BACKUP";
const ENCRYPTED_BACKUP_FORMAT = "BEBESTAT_ENCRYPTED_BACKUP";
const LEGACY_ENCRYPTED_BACKUP_FORMAT = "HARUWA_ENCRYPTED_BACKUP";
const BACKUP_VERSION = 3;
type BackupVersion = 1 | 2 | typeof BACKUP_VERSION;
const PBKDF2_ITERATIONS = 250_000;

export const LAST_BACKUP_AT_STORAGE_KEY = "bebestat-last-backup-at";

export type LocalBackupPayload = {
  format: typeof BACKUP_FORMAT | typeof LEGACY_BACKUP_FORMAT;
  version: BackupVersion;
  exportedAt: string;
  database: {
    name: string;
    schemaVersion: number;
  };
  tables: {
    babies: Baby[];
    careEvents: CareEvent[];
    feedingDetails: FeedingDetail[];
    feedingSegments: FeedingSegment[];
    diaperDetails: DiaperDetail[];
    /** Added in v0.2; absent in older version-1 backups. */
    measurementDetails?: MeasurementDetail[];
    /** Added in v0.2; absent in older version-1 backups. */
    healthObservationItems?: HealthObservationItem[];
    supplementPresets?: SupplementPreset[];
    solidFoodPresets?: SupplementPreset[];
    appState: LocalAppState[];
    localMutations: LocalMutation[];
    syncStates: LocalSyncState[];
    localConflicts: LocalConflict[];
  };
};

export type EncryptedLocalBackup = {
  format: typeof ENCRYPTED_BACKUP_FORMAT | typeof LEGACY_ENCRYPTED_BACKUP_FORMAT;
  version: BackupVersion;
  encryption: {
    algorithm: "AES-GCM";
    keyLength: 256;
    kdf: "PBKDF2-SHA-256";
    iterations: number;
    salt: string;
    iv: string;
  };
  ciphertext: string;
};

export type LocalBackupSummary = {
  babyCount: number;
  activeEventCount: number;
  feedingCount: number;
  diaperCount: number;
  deletedEventCount: number;
  pendingMutationCount: number;
  firstOccurredAt: string | null;
  lastOccurredAt: string | null;
};

export type LocalBackupBabySummary = {
  id: string;
  displayName: string;
  birthDate: string;
  activeEventCount: number;
  feedingCount: number;
  diaperCount: number;
};

export type RestoreLocalBackupResult = {
  babyCount: number;
  eventCount: number;
  mutationCount: number;
};

export type LocalBackupSource = {
  id: string;
  label: string;
  backup: LocalBackupPayload;
};

export type BackupMergeBabyGroup = {
  id: string;
  canonicalBabyId: string;
  babyIds: string[];
  displayName: string;
  birthDate: string;
  sourceIds: string[];
  sourceLabels: string[];
  activeEventCount: number;
  feedingCount: number;
  diaperCount: number;
};

export type BackupMergeDuplicateCandidate = {
  id: string;
  babyGroupId: string;
  eventIds: string[];
  sourceLabels: string[];
  occurredAt: string;
  kind: "BREAST" | "BOTTLE" | "DIAPER" | "SLEEP" | "MEASUREMENT" | "OBSERVATION" | ExtraRecord["kind"];
  extra?: ExtraRecord;
  breastSeconds: number | null;
  bottleMl: number | null;
  bottleAmountKnown: boolean | null;
  bottleMilkType: FeedingDetail["milkType"];
  bottleDurationSeconds: number | null;
  hasUrine: boolean | null;
  hasStool: boolean | null;
};

type BackupBabyCandidate = {
  baby: Baby;
  sourceIds: string[];
};

type BackupEventBundle = {
  event: CareEvent;
  feeding: FeedingDetail | null;
  segments: FeedingSegment[];
  diaper: DiaperDetail | null;
  measurement: MeasurementDetail | null;
  observations: HealthObservationItem[];
  sourceIds: string[];
  sourceLabels: string[];
  exportedAt: string;
  babyGroupId: string;
};

export type BackupMergePreview = {
  sources: Array<{ id: string; label: string; exportedAt: string }>;
  babyGroups: BackupMergeBabyGroup[];
  duplicateCandidates: BackupMergeDuplicateCandidate[];
  inputActiveEventCount: number;
  exactDuplicateEventCount: number;
  uniqueActiveEventCount: number;
  internal: {
    babies: BackupBabyCandidate[];
    eventBundles: BackupEventBundle[];
    presets?: SupplementPreset[];
    solidFoodPresets?: SupplementPreset[];
  };
};

export type BackupMergeDecision = "MERGE" | "KEEP";

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function deriveBackupKey(password: string, salt: Uint8Array, usage: KeyUsage) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

export async function collectLocalBackup(db: Dexie, prefix = ""): Promise<LocalBackupPayload> {
  const backupStores = [
    "babies", "careEvents", "feedingDetails", "feedingSegments", "diaperDetails", "measurementDetails",
    "healthObservationItems", "appState", "localMutations", "syncStates", "localConflicts", "extraCareEvents",
    "extraMutations", "supplementPresets", "solidFoodEvents", "solidFoodPresets", "solidFoodMutations",
  ];
  await db.open();
  const names = new Set(db.tables.map(({ name }) => name));
  const stores = backupStores.map((name) => prefix + name).filter((name) => names.has(name));
  function read<T>(name: string): Promise<T[]> {
    return names.has(prefix + name) ? db.table<T>(prefix + name).toArray() : Promise.resolve([]);
  }

  async function readTables() {
    const babies = await read<Baby>("babies");
    const scopesByBaby = new Map(babies.map((baby) => [baby.id, baby.scopeId]));
    const extraCareEvents = (await read<CareEvent>("extraCareEvents")).filter((event) => scopesByBaby.get(event.babyId) === event.scopeId
      && (!event.deletedAt || (event.endedAt === null && isExtraRecord(event.extra, event.eventType))));
    const supplementPresets = (await read<SupplementPreset>("supplementPresets")).filter((preset) => scopesByBaby.get(preset.babyId) === preset.scopeId);
    const foodEvents = (await read<CareEvent>("solidFoodEvents")).filter((event) => scopesByBaby.get(event.babyId) === event.scopeId && (!event.deletedAt
      || (event.endedAt === null && isExtraRecord(event.extra, event.eventType) && isSolidFoodNote(event.note))));
    const solidFoodPresets = (await read<SupplementPreset>("solidFoodPresets")).filter((preset) => scopesByBaby.get(preset.babyId) === preset.scopeId);
    const extraIds = new Set([...extraCareEvents, ...supplementPresets].map(({ id }) => id));
    const foodScopeById = new Map([...foodEvents, ...solidFoodPresets].map(({ id, scopeId }) => [id, scopeId]));
    return {
      babies,
      careEvents: [...await read<CareEvent>("careEvents"), ...extraCareEvents, ...foodEvents],
      supplementPresets,
      solidFoodPresets,
      feedingDetails: await read<FeedingDetail>("feedingDetails"),
      feedingSegments: await read<FeedingSegment>("feedingSegments"),
      diaperDetails: await read<DiaperDetail>("diaperDetails"),
      measurementDetails: await read<MeasurementDetail>("measurementDetails"),
      healthObservationItems: await read<HealthObservationItem>("healthObservationItems"),
      appState: await read<LocalAppState>("appState"),
      localMutations: [
        ...await read<LocalMutation>("localMutations"),
        ...(await read<LocalMutation>("extraMutations")).filter((edit) => extraIds.has(edit.entityId)),
        ...(await read<LocalMutation>("solidFoodMutations")).filter((edit) => foodScopeById.get(edit.entityId) === edit.scopeId),
      ],
      syncStates: await read<LocalSyncState>("syncStates"),
      localConflicts: await read<LocalConflict>("localConflicts"),
    };
  }
  const tables = stores.length ? await db.transaction("r", stores, readTables) : await readTables();
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    database: { name: db.name, schemaVersion: db.verno },
    tables,
  };
}

export function collectDeviceBackup(): Promise<LocalBackupPayload> {
  return readDeviceDatabaseForBackup(async (db, prefix) => {
    const backup = await collectLocalBackup(db, prefix);
    return { ...backup, database: { ...backup.database, name: LOCAL_DATABASE_NAME } };
  });
}

export function summarizeLocalBackup(backup: LocalBackupPayload): LocalBackupSummary {
  const activeEvents = backup.tables.careEvents.filter((event) => !event.deletedAt);
  const occurredAtValues = activeEvents.map((event) => event.occurredAt).sort();

  return {
    babyCount: backup.tables.babies.length,
    activeEventCount: activeEvents.length,
    feedingCount: activeEvents.filter((event) => event.eventType === "FEEDING").length,
    diaperCount: activeEvents.filter((event) => event.eventType === "DIAPER").length,
    deletedEventCount: backup.tables.careEvents.length - activeEvents.length,
    pendingMutationCount: backup.tables.localMutations.length,
    firstOccurredAt: occurredAtValues[0] ?? null,
    lastOccurredAt: occurredAtValues.at(-1) ?? null,
  };
}

export function summarizeBackupBabies(backup: LocalBackupPayload): LocalBackupBabySummary[] {
  return backup.tables.babies
    .filter((baby) => !baby.archivedAt)
    .map((baby) => {
      const events = backup.tables.careEvents.filter((event) => event.babyId === baby.id && !event.deletedAt);
      return {
        id: baby.id,
        displayName: baby.displayName,
        birthDate: baby.birthDate,
        activeEventCount: events.length,
        feedingCount: events.filter((event) => event.eventType === "FEEDING").length,
        diaperCount: events.filter((event) => event.eventType === "DIAPER").length,
      };
    })
    .sort((left, right) => right.activeEventCount - left.activeEventCount || left.displayName.localeCompare(right.displayName));
}

function preferredVersion<T extends { version: number; updatedAt: string }>(left: T, right: T) {
  if (right.version !== left.version) return right.version > left.version ? right : left;
  return right.updatedAt > left.updatedAt ? right : left;
}

function babyIdentity(baby: Baby) {
  return `${baby.displayName.trim().toLocaleLowerCase()}|${baby.birthDate}`;
}

function segmentDuration(segment: FeedingSegment, exportedAt: string) {
  const end = new Date(segment.endedAt ?? exportedAt).getTime();
  const start = new Date(segment.startedAt).getTime();
  return Math.max(0, Math.round((end - start) / 1000));
}

function eventKind(bundle: BackupEventBundle): BackupMergeDuplicateCandidate["kind"] {
  if (isExtraEventType(bundle.event.eventType)) return bundle.event.eventType;
  if (bundle.event.eventType === "DIAPER") return "DIAPER";
  if (bundle.event.eventType === "SLEEP") return "SLEEP";
  if (bundle.event.eventType === "MEASUREMENT") return "MEASUREMENT";
  if (bundle.event.eventType === "OBSERVATION") return "OBSERVATION";
  return bundle.feeding?.method === "BOTTLE" ? "BOTTLE" : "BREAST";
}

function eventSemanticKey(bundle: BackupEventBundle) {
  const kind = eventKind(bundle);
  if (kind === "BOTTLE") {
    return [kind, bundle.feeding?.milkType ?? "", bundle.feeding?.amountKnown ? "KNOWN" : "UNKNOWN", bundle.feeding?.consumedMl ?? "", bundle.feeding?.offeredMl ?? "", bundle.feeding?.durationSeconds ?? ""].join("|");
  }
  if (kind === "DIAPER") {
    return [kind, bundle.diaper?.hasUrine ?? false, bundle.diaper?.hasStool ?? false, bundle.diaper?.urineAmount ?? "", bundle.diaper?.stoolAmount ?? "", bundle.diaper?.stoolColor ?? "", bundle.diaper?.stoolConsistency ?? ""].join("|");
  }
  if (kind === "SLEEP") return [kind, bundle.event.sleepKind ?? "", bundle.event.endedAt ? Math.round((new Date(bundle.event.endedAt).getTime() - new Date(bundle.event.occurredAt).getTime()) / 30_000) : "OPEN"].join("|");
  if (kind === "MEASUREMENT") return [kind, bundle.measurement?.kind ?? "", bundle.measurement?.value ?? "", bundle.measurement?.unit ?? ""].join("|");
  if (kind === "OBSERVATION") return [kind, ...bundle.observations.map((item) => `${item.code}:${item.value}`).sort()].join("|");
  if (kind === "SOLID_FOOD") return JSON.stringify([kind, bundle.event.extra && "name" in bundle.event.extra
    ? bundle.event.extra.name : null, bundle.event.note ?? null]);
  if (isExtraEventType(kind)) return JSON.stringify(bundle.event.extra);
  const sideSeconds = bundle.segments.reduce((totals, segment) => {
    totals[segment.side] += segmentDuration(segment, bundle.exportedAt);
    return totals;
  }, { LEFT: 0, RIGHT: 0 });
  return [kind, Math.round(sideSeconds.LEFT / 30), Math.round(sideSeconds.RIGHT / 30), bundle.segments.length].join("|");
}

function bundleCompleteness(bundle: BackupEventBundle) {
  return Number(Boolean(bundle.feeding)) + Number(Boolean(bundle.diaper)) + Number(Boolean(bundle.measurement)) + bundle.segments.length + bundle.observations.length;
}

function preferredBundle(left: BackupEventBundle, right: BackupEventBundle) {
  if (right.event.version !== left.event.version) return right.event.version > left.event.version ? right : left;
  if (right.event.updatedAt !== left.event.updatedAt) return right.event.updatedAt > left.event.updatedAt ? right : left;
  return bundleCompleteness(right) > bundleCompleteness(left) ? right : left;
}

export function analyzeLocalBackupMerge(sources: LocalBackupSource[]): BackupMergePreview {
  if (sources.length === 0) throw new Error("BACKUP_SOURCES_REQUIRED");
  for (const source of sources) assertRestorableBackup(source.backup);

  const sourceLabelById = new Map(sources.map((source) => [source.id, source.label]));
  const babyById = new Map<string, BackupBabyCandidate>();
  for (const source of sources) {
    for (const baby of source.backup.tables.babies.filter((item) => !item.archivedAt)) {
      const existing = babyById.get(baby.id);
      if (!existing) {
        babyById.set(baby.id, { baby, sourceIds: [source.id] });
      } else {
        existing.baby = preferredVersion(existing.baby, baby);
        if (!existing.sourceIds.includes(source.id)) existing.sourceIds.push(source.id);
      }
    }
  }

  const identityGroups = new Map<string, BackupBabyCandidate[]>();
  for (const candidate of babyById.values()) {
    const key = babyIdentity(candidate.baby);
    identityGroups.set(key, [...(identityGroups.get(key) ?? []), candidate]);
  }

  const eventCountByBabyId = new Map<string, number>();
  for (const source of sources) {
    for (const event of source.backup.tables.careEvents.filter((item) => !item.deletedAt)) {
      eventCountByBabyId.set(event.babyId, (eventCountByBabyId.get(event.babyId) ?? 0) + 1);
    }
  }

  const babyGroupByBabyId = new Map<string, string>();
  const canonicalBabyByGroup = new Map<string, BackupBabyCandidate>();
  for (const candidates of identityGroups.values()) {
    candidates.sort((left, right) => {
      const eventDifference = (eventCountByBabyId.get(right.baby.id) ?? 0) - (eventCountByBabyId.get(left.baby.id) ?? 0);
      return eventDifference || left.baby.createdAt.localeCompare(right.baby.createdAt);
    });
    const canonical = candidates[0];
    canonicalBabyByGroup.set(canonical.baby.id, canonical);
    for (const candidate of candidates) babyGroupByBabyId.set(candidate.baby.id, canonical.baby.id);
  }

  function mergedPresets(key: "supplementPresets" | "solidFoodPresets") {
    const presetById = new Map<string, SupplementPreset>();
    for (const source of sources) {
      for (const preset of source.backup.tables[key] ?? []) {
        const babyId = babyGroupByBabyId.get(preset.babyId);
        if (!babyId) continue;
        const current = presetById.get(preset.id);
        const candidate = { ...preset, babyId };
        presetById.set(preset.id, current ? preferredVersion(current, candidate) : candidate);
      }
    }
    return [...presetById.values()];
  }

  const flattenedActiveCount = sources.reduce((count, source) => count + source.backup.tables.careEvents.filter((event) => !event.deletedAt).length, 0);
  const bundleByEventId = new Map<string, BackupEventBundle>();
  for (const source of sources) {
    const feedingById = new Map(source.backup.tables.feedingDetails.map((detail) => [detail.eventId, { ...detail, durationSeconds: detail.durationSeconds ?? null }]));
    const diaperById = new Map(source.backup.tables.diaperDetails.map((detail) => [detail.eventId, detail]));
    const measurementById = new Map((source.backup.tables.measurementDetails ?? []).map((detail) => [detail.eventId, detail]));
    const observationsById = (source.backup.tables.healthObservationItems ?? []).reduce((map, item) => {
      map.set(item.eventId, [...(map.get(item.eventId) ?? []), item]);
      return map;
    }, new Map<string, HealthObservationItem[]>());
    const segmentsById = source.backup.tables.feedingSegments.reduce((map, segment) => {
      map.set(segment.eventId, [...(map.get(segment.eventId) ?? []), segment]);
      return map;
    }, new Map<string, FeedingSegment[]>());
    for (const event of source.backup.tables.careEvents) {
      const babyGroupId = babyGroupByBabyId.get(event.babyId);
      if (!babyGroupId) continue;
      const incoming: BackupEventBundle = {
        event,
        feeding: feedingById.get(event.id) ?? null,
        segments: (segmentsById.get(event.id) ?? []).sort((left, right) => left.sequence - right.sequence),
        diaper: diaperById.get(event.id) ?? null,
        measurement: measurementById.get(event.id) ?? null,
        observations: observationsById.get(event.id) ?? [],
        sourceIds: [source.id],
        sourceLabels: [source.label],
        exportedAt: source.backup.exportedAt,
        babyGroupId,
      };
      const existing = bundleByEventId.get(event.id);
      if (!existing) {
        bundleByEventId.set(event.id, incoming);
      } else {
        const sleepIntervalDifference = existing.event.eventType === "SLEEP" && incoming.event.eventType === "SLEEP"
          ? Date.parse(incoming.event.updatedAt) - Date.parse(existing.event.updatedAt) : 0;
        const preferred = sleepIntervalDifference
          ? (sleepIntervalDifference > 0 ? incoming : existing)
          : preferredBundle(existing, incoming);
        if (preferred.event.eventType === "SLEEP") {
          const latestCategory = [existing.event, event].filter((item) => item.sleepKind !== undefined).sort((left, right) =>
            Date.parse(right.sleepKindEditedAt ?? right.updatedAt) - Date.parse(left.sleepKindEditedAt ?? left.updatedAt)
            || (right.sleepKindEditId ?? "").localeCompare(left.sleepKindEditId ?? "")
            || right.version - left.version)[0];
          if (latestCategory) {
            const { sleepKind, sleepKindEditedAt, sleepKindEditId } = latestCategory;
            preferred.event = { ...preferred.event, sleepKind, sleepKindEditedAt, sleepKindEditId };
          }
        }
        preferred.sourceIds = Array.from(new Set([...existing.sourceIds, source.id]));
        preferred.sourceLabels = preferred.sourceIds.map((id) => sourceLabelById.get(id) ?? id);
        bundleByEventId.set(event.id, preferred);
      }
    }
  }

  const eventBundles = Array.from(bundleByEventId.values());
  const babyGroups: BackupMergeBabyGroup[] = [];
  for (const [groupId, canonical] of canonicalBabyByGroup) {
    const candidates = identityGroups.get(babyIdentity(canonical.baby)) ?? [canonical];
    const bundles = eventBundles.filter((bundle) => bundle.babyGroupId === groupId && !bundle.event.deletedAt);
    const sourceIds = Array.from(new Set(candidates.flatMap((candidate) => candidate.sourceIds)));
    babyGroups.push({
      id: groupId,
      canonicalBabyId: canonical.baby.id,
      babyIds: candidates.map((candidate) => candidate.baby.id),
      displayName: canonical.baby.displayName,
      birthDate: canonical.baby.birthDate,
      sourceIds,
      sourceLabels: sourceIds.map((id) => sourceLabelById.get(id) ?? id),
      activeEventCount: bundles.length,
      feedingCount: bundles.filter((bundle) => bundle.event.eventType === "FEEDING").length,
      diaperCount: bundles.filter((bundle) => bundle.event.eventType === "DIAPER").length,
    });
  }
  babyGroups.sort((left, right) => right.activeEventCount - left.activeEventCount || left.displayName.localeCompare(right.displayName));

  const duplicateCandidates: BackupMergeDuplicateCandidate[] = [];
  const semanticGroups = new Map<string, BackupEventBundle[]>();
  for (const bundle of eventBundles.filter((item) => !item.event.deletedAt)) {
    const key = `${bundle.babyGroupId}|${eventSemanticKey(bundle)}`;
    semanticGroups.set(key, [...(semanticGroups.get(key) ?? []), bundle]);
  }
  for (const bundles of semanticGroups.values()) {
    bundles.sort((left, right) => left.event.occurredAt.localeCompare(right.event.occurredAt));
    let cluster: BackupEventBundle[] = [];
    for (const bundle of bundles) {
      const clusterStart = cluster[0] ? new Date(cluster[0].event.occurredAt).getTime() : 0;
      const occurredAt = new Date(bundle.event.occurredAt).getTime();
      if (cluster.length > 0 && occurredAt - clusterStart > 120_000) {
        if (cluster.length > 1) duplicateCandidates.push(duplicateCandidate(cluster));
        cluster = [];
      }
      cluster.push(bundle);
    }
    if (cluster.length > 1) duplicateCandidates.push(duplicateCandidate(cluster));
  }

  const uniqueActiveEventCount = eventBundles.filter((bundle) => !bundle.event.deletedAt).length;
  return {
    sources: sources.map((source) => ({ id: source.id, label: source.label, exportedAt: source.backup.exportedAt })),
    babyGroups,
    duplicateCandidates,
    inputActiveEventCount: flattenedActiveCount,
    exactDuplicateEventCount: Math.max(0, flattenedActiveCount - uniqueActiveEventCount),
    uniqueActiveEventCount,
    internal: {
      babies: Array.from(babyById.values()), eventBundles,
      presets: mergedPresets("supplementPresets"), solidFoodPresets: mergedPresets("solidFoodPresets"),
    },
  };
}

function duplicateCandidate(cluster: BackupEventBundle[]): BackupMergeDuplicateCandidate {
  const first = cluster[0];
  const kind = eventKind(first);
  const breastSeconds = kind === "BREAST"
    ? first.segments.reduce((total, segment) => total + segmentDuration(segment, first.exportedAt), 0)
    : null;
  return {
    id: `duplicate:${cluster.map((bundle) => bundle.event.id).sort().join(":")}`,
    babyGroupId: first.babyGroupId,
    eventIds: cluster.map((bundle) => bundle.event.id),
    sourceLabels: Array.from(new Set(cluster.flatMap((bundle) => bundle.sourceLabels))),
    occurredAt: first.event.occurredAt,
    kind,
    extra: first.event.extra,
    breastSeconds,
    bottleMl: kind === "BOTTLE" ? first.feeding?.consumedMl ?? null : null,
    bottleAmountKnown: kind === "BOTTLE" ? first.feeding?.amountKnown ?? false : null,
    bottleMilkType: kind === "BOTTLE" ? first.feeding?.milkType ?? null : null,
    bottleDurationSeconds: kind === "BOTTLE" ? first.feeding?.durationSeconds ?? null : null,
    hasUrine: kind === "DIAPER" ? first.diaper?.hasUrine ?? false : null,
    hasStool: kind === "DIAPER" ? first.diaper?.hasStool ?? false : null,
  };
}

export function buildMergedLocalBackup(
  preview: BackupMergePreview,
  selectedBabyGroupIds: string[],
  duplicateDecisions: Record<string, BackupMergeDecision>,
): LocalBackupPayload {
  const selectedGroups = new Set(selectedBabyGroupIds);
  if (selectedGroups.size === 0) throw new Error("BACKUP_BABY_SELECTION_INVALID");
  const relevantCandidates = preview.duplicateCandidates.filter((candidate) => selectedGroups.has(candidate.babyGroupId));
  if (relevantCandidates.some((candidate) => !duplicateDecisions[candidate.id])) throw new Error("BACKUP_DUPLICATE_DECISION_REQUIRED");

  const groups = preview.babyGroups.filter((group) => selectedGroups.has(group.id));
  if (groups.length !== selectedGroups.size) throw new Error("BACKUP_BABY_SELECTION_INVALID");
  const canonicalByGroup = new Map(groups.map((group) => [group.id, group.canonicalBabyId]));
  const babyById = new Map(preview.internal.babies.map((candidate) => [candidate.baby.id, candidate.baby]));
  const babies = groups.map((group) => {
    const baby = babyById.get(group.canonicalBabyId);
    if (!baby) throw new Error("BACKUP_DATA_INVALID");
    return { ...baby, archivedAt: null };
  });

  const removedEventIds = new Set<string>();
  for (const candidate of relevantCandidates) {
    if (duplicateDecisions[candidate.id] !== "MERGE") continue;
    const bundles = preview.internal.eventBundles.filter((bundle) => candidate.eventIds.includes(bundle.event.id));
    const keep = bundles.reduce((preferred, bundle) => preferredBundle(preferred, bundle));
    for (const bundle of bundles) if (bundle.event.id !== keep.event.id) removedEventIds.add(bundle.event.id);
  }

  const bundles = preview.internal.eventBundles.filter((bundle) => selectedGroups.has(bundle.babyGroupId) && !removedEventIds.has(bundle.event.id));
  const events: CareEvent[] = [];
  const feedingDetails: FeedingDetail[] = [];
  const feedingSegments: FeedingSegment[] = [];
  const diaperDetails: DiaperDetail[] = [];
  const measurementDetails: MeasurementDetail[] = [];
  const healthObservationItems: HealthObservationItem[] = [];
  for (const bundle of bundles) {
    const canonicalBabyId = canonicalByGroup.get(bundle.babyGroupId);
    if (!canonicalBabyId) continue;
    const closesOldTimer = (bundle.feeding?.method === "BREAST" || bundle.event.eventType === "SLEEP") && !bundle.event.endedAt;
    events.push({ ...bundle.event, babyId: canonicalBabyId, endedAt: closesOldTimer ? bundle.exportedAt : bundle.event.endedAt });
    if (bundle.feeding) feedingDetails.push(bundle.feeding);
    if (bundle.diaper) diaperDetails.push(bundle.diaper);
    if (bundle.measurement) measurementDetails.push(bundle.measurement);
    healthObservationItems.push(...bundle.observations);
    feedingSegments.push(...bundle.segments.map((segment) => closesOldTimer && !segment.endedAt ? { ...segment, endedAt: bundle.exportedAt } : segment));
  }

  const selectedIds = new Set(babies.map(({ id }) => id));
  function selectedPresets(presets: SupplementPreset[] = []) {
    const activeNames = new Set<string>();
    return presets.filter((preset) => selectedIds.has(preset.babyId))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
      .map((preset) => {
        if (preset.archivedAt) return preset;
        const key = `${preset.babyId}:${preset.name.toLowerCase()}`;
        if (activeNames.has(key)) return { ...preset, archivedAt: preset.updatedAt };
        activeNames.add(key);
        return preset;
      });
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    database: { name: "bebestat-merged-backup", schemaVersion: 3 },
    tables: {
      babies,
      careEvents: events,
      supplementPresets: selectedPresets(preview.internal.presets),
      solidFoodPresets: selectedPresets(preview.internal.solidFoodPresets),
      feedingDetails,
      feedingSegments,
      diaperDetails,
      measurementDetails,
      healthObservationItems,
      appState: [],
      localMutations: [],
      syncStates: [],
      localConflicts: [],
    },
  };
}

function assertRestorableBackup(backup: LocalBackupPayload) {
  if ((backup.format !== BACKUP_FORMAT && backup.format !== LEGACY_BACKUP_FORMAT) || (backup.version !== 1 && backup.version !== 2 && backup.version !== BACKUP_VERSION) || !backup.tables) {
    throw new Error("BACKUP_FORMAT_UNSUPPORTED");
  }
  const babyIds = new Set(backup.tables.babies.map((baby) => baby.id));
  if (babyIds.size !== backup.tables.babies.length) throw new Error("BACKUP_DATA_INVALID");
  const eventIds = new Set(backup.tables.careEvents.map((event) => event.id));
  if (eventIds.size !== backup.tables.careEvents.length) throw new Error("BACKUP_DATA_INVALID");
  const foodPresets = backup.tables.solidFoodPresets ?? [];
  const presets = [...(backup.tables.supplementPresets ?? []), ...foodPresets];
  if ((backup.version < 3 && foodPresets.length > 0) || new Set(presets.map(({ id }) => id)).size !== presets.length
    || presets.some((preset) => backup.version === 1 || !babyIds.has(preset.babyId) || !isSupplementName(preset.name))) {
    throw new Error("BACKUP_DATA_INVALID");
  }
  if (backup.tables.careEvents.some((event) => isExtraEventType(event.eventType)
    ? backup.version === 1 || event.endedAt !== null || !isExtraRecord(event.extra, event.eventType)
      || (event.eventType === "SOLID_FOOD" && (backup.version < 3 || !isSolidFoodNote(event.note)))
      || (!event.deletedAt && (!Number.isFinite(Date.parse(event.occurredAt)) || Date.parse(event.occurredAt) > Date.now() + 300_000))
    : event.extra !== undefined)) throw new Error("BACKUP_DATA_INVALID");
  if (backup.tables.careEvents.some((event) => !babyIds.has(event.babyId) || !hasValidSleepKind(event))) throw new Error("BACKUP_DATA_INVALID");
  if (backup.tables.feedingDetails.some((detail) => !eventIds.has(detail.eventId))) throw new Error("BACKUP_DATA_INVALID");
  if (backup.tables.feedingDetails.some((detail) => !isBottleFeedingDurationValid(detail.durationSeconds))) throw new Error("BACKUP_DATA_INVALID");
  if (backup.tables.diaperDetails.some((detail) => !eventIds.has(detail.eventId))) throw new Error("BACKUP_DATA_INVALID");
  if ((backup.tables.measurementDetails ?? []).some((detail) => !eventIds.has(detail.eventId))) throw new Error("BACKUP_DATA_INVALID");
  if ((backup.tables.healthObservationItems ?? []).some((detail) => !eventIds.has(detail.eventId))) throw new Error("BACKUP_DATA_INVALID");
  if (backup.tables.feedingSegments.some((segment) => !eventIds.has(segment.eventId))) throw new Error("BACKUP_DATA_INVALID");

  const feedingEventIds = backup.tables.feedingDetails.map((detail) => detail.eventId);
  if (new Set(feedingEventIds).size !== feedingEventIds.length) throw new Error("BACKUP_DATA_INVALID");
  const diaperEventIds = backup.tables.diaperDetails.map((detail) => detail.eventId);
  if (new Set(diaperEventIds).size !== diaperEventIds.length) throw new Error("BACKUP_DATA_INVALID");
  const measurementEventIds = (backup.tables.measurementDetails ?? []).map((detail) => detail.eventId);
  if (new Set(measurementEventIds).size !== measurementEventIds.length) throw new Error("BACKUP_DATA_INVALID");
  if ((backup.tables.measurementDetails ?? []).some((detail) =>
    !isMeasurementValueValid(detail.kind, detail.value)
    || (detail.kind === "WEIGHT" ? detail.unit !== "G" : detail.unit !== "CELSIUS")
  )) throw new Error("BACKUP_DATA_INVALID");
  const segmentIds = backup.tables.feedingSegments.map((segment) => segment.id);
  if (new Set(segmentIds).size !== segmentIds.length) throw new Error("BACKUP_DATA_INVALID");
}

export async function restoreLocalBackup(
  db: BebeStatDatabase,
  backup: LocalBackupPayload,
  targetScopeId: string,
  selectedBabyIds: string[],
): Promise<RestoreLocalBackupResult> {
  assertRestorableBackup(backup);
  const selected = new Set(selectedBabyIds);
  const babies = backup.tables.babies
    .filter((baby) => selected.has(baby.id) && !baby.archivedAt)
    .map((baby) => ({ ...baby, scopeId: targetScopeId, archivedAt: null }));
  if (babies.length === 0 || babies.length !== selected.size) throw new Error("BACKUP_BABY_SELECTION_INVALID");

  const restoredBabyIds = new Set(babies.map((baby) => baby.id));
  const sourceEvents = backup.tables.careEvents.filter((event) => restoredBabyIds.has(event.babyId));
  const eventIds = new Set(sourceEvents.map((event) => event.id));
  const presetsForScope = (presets: SupplementPreset[] = []) => presets.filter((preset) => restoredBabyIds.has(preset.babyId))
    .map((preset) => ({ ...preset, scopeId: targetScopeId }));
  const supplementPresets = presetsForScope(backup.tables.supplementPresets);
  const solidFoodPresets = presetsForScope(backup.tables.solidFoodPresets);
  const feedingDetails = backup.tables.feedingDetails
    .filter((detail) => eventIds.has(detail.eventId))
    .map((detail) => ({ ...detail, durationSeconds: detail.durationSeconds ?? null }));
  const breastEventIds = new Set(feedingDetails.filter((detail) => detail.method === "BREAST").map((detail) => detail.eventId));
  const openIntervalEventIds = new Set(sourceEvents.filter((event) => !event.endedAt && (breastEventIds.has(event.id) || event.eventType === "SLEEP")).map((event) => event.id));
  const events = sourceEvents.map((event) => ({
    ...event,
    scopeId: targetScopeId,
    endedAt: openIntervalEventIds.has(event.id) ? backup.exportedAt : event.endedAt,
  }));
  const feedingSegments = backup.tables.feedingSegments
    .filter((segment) => eventIds.has(segment.eventId))
    .map((segment) => breastEventIds.has(segment.eventId) && !segment.endedAt ? { ...segment, endedAt: backup.exportedAt } : segment);
  const diaperDetails = backup.tables.diaperDetails.filter((detail) => eventIds.has(detail.eventId));
  const measurementDetails = (backup.tables.measurementDetails ?? []).filter((detail) => eventIds.has(detail.eventId));
  const healthObservationItems = (backup.tables.healthObservationItems ?? []).filter((detail) => eventIds.has(detail.eventId));

  const mutationTimestamp = Date.now();
  const mutations: LocalMutation[] = [
    ...babies.map((baby, index) => ({
      id: createUuidV7(),
      scopeId: targetScopeId,
      entityId: baby.id,
      operation: "CREATE" as const,
      entityType: "BABY" as const,
      payload: baby,
      baseVersion: null,
      createdAt: new Date(mutationTimestamp + index).toISOString(),
      attempts: 0,
      lastError: null,
    })),
    ...events.map((event, index) => ({
      id: createUuidV7(),
      scopeId: targetScopeId,
      entityId: event.id,
      operation: "CREATE" as const,
      entityType: "CARE_EVENT" as const,
      payload: { event },
      baseVersion: null,
      createdAt: new Date(mutationTimestamp + babies.length + index).toISOString(),
      attempts: 0,
      lastError: null,
    })),
  ];

  const extras = events.filter((event) => isExtraEventType(event.eventType));
  const extraIds = new Set(extras.map(({ id }) => id));
  const legacyMutations = mutations.filter((edit) => edit.entityType === "BABY" || !extraIds.has(edit.entityId));
  const legacyEvents = events.filter((event) => !extraIds.has(event.id));
  const extraGroups = [
    { solidFood: false, events: extras.filter(({ eventType }) => eventType !== "SOLID_FOOD"), presets: supplementPresets },
    { solidFood: true, events: extras.filter(({ eventType }) => eventType === "SOLID_FOOD"), presets: solidFoodPresets },
  ].map((group) => {
    const groupIds = new Set(group.events.map(({ id }) => id));
    const queued: LocalMutation[] = [
      ...mutations.filter((edit) => edit.entityType === "CARE_EVENT" && groupIds.has(edit.entityId)),
      ...group.presets.map((preset, index): LocalMutation => ({
        id: createUuidV7(), scopeId: targetScopeId, entityId: preset.id, operation: "CREATE",
        entityType: group.solidFood ? "SOLID_FOOD_PRESET" : "SUPPLEMENT_PRESET",
        payload: preset, baseVersion: null,
        createdAt: new Date(mutationTimestamp + babies.length + events.length + index).toISOString(),
        attempts: 0, lastError: null,
      })),
    ];
    return { ...group, queued };
  });
  if (extraGroups[1].queued.length) await requireExtraStorage(targetScopeId, true);
  else if (extraGroups[0].queued.length) await requireExtraStorage(targetScopeId);

  await db.transaction(
    "rw",
    [db.babies, db.careEvents, db.feedingDetails, db.feedingSegments, db.diaperDetails, db.measurementDetails, db.healthObservationItems, db.appState, db.localMutations, db.syncStates, db.localConflicts, db.extraCareEvents, db.supplementPresets, db.extraMutations,
      db.solidFoodEvents, db.solidFoodPresets, db.solidFoodMutations],
    async () => {
      const existing = await Promise.all([
        db.babies.where("scopeId").equals(targetScopeId).first(),
        db.careEvents.where("scopeId").equals(targetScopeId).first(),
        db.solidFoodEvents.where("scopeId").equals(targetScopeId).first(),
        db.solidFoodPresets.where("scopeId").equals(targetScopeId).first(),
        db.solidFoodMutations.where("scopeId").equals(targetScopeId).first(),
        db.solidFoodEvents.bulkGet(extraGroups[1].events.map(({ id }) => id)),
        db.solidFoodPresets.bulkGet(solidFoodPresets.map(({ id }) => id)),
      ]);
      if (existing.flat().some(Boolean)) throw new Error("RESTORE_TARGET_NOT_EMPTY");

      const state = await db.appState.get(targetScopeId);
      if (!state) throw new Error("RESTORE_TARGET_NOT_READY");
      await db.babies.bulkPut(babies);
      if (legacyEvents.length > 0) await db.careEvents.bulkPut(legacyEvents);
      for (const group of extraGroups) {
        const stores = db.extraRecordStores(group.solidFood);
        await stores.events.bulkPut(group.events);
        await stores.presets.bulkPut(group.presets);
        await stores.mutations.bulkPut(group.queued);
      }
      if (feedingDetails.length > 0) await db.feedingDetails.bulkPut(feedingDetails);
      if (feedingSegments.length > 0) await db.feedingSegments.bulkPut(feedingSegments);
      if (diaperDetails.length > 0) await db.diaperDetails.bulkPut(diaperDetails);
      if (measurementDetails.length > 0) await db.measurementDetails.bulkPut(measurementDetails);
      if (healthObservationItems.length > 0) await db.healthObservationItems.bulkPut(healthObservationItems);
      if (legacyMutations.length > 0) await db.localMutations.bulkPut(legacyMutations);
      await db.syncStates.delete(targetScopeId);
      await db.localConflicts.where("scopeId").equals(targetScopeId).delete();
      await db.appState.put({
        ...state,
        activeBabyId: babies[0].id,
        activeTimers: [],
        updatedAt: new Date().toISOString(),
      });
    },
  );

  return { babyCount: babies.length, eventCount: events.length, mutationCount: legacyMutations.length + extraGroups[0].queued.length + extraGroups[1].queued.length };
}

export async function encryptLocalBackup(backup: LocalBackupPayload, password: string): Promise<EncryptedLocalBackup> {
  if (password.length < 8) throw new Error("BACKUP_PASSWORD_TOO_SHORT");

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(password, salt, "encrypt");
  const plaintext = new TextEncoder().encode(JSON.stringify({ ...backup, format: BACKUP_FORMAT }));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);

  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: backup.version,
    encryption: {
      algorithm: "AES-GCM",
      keyLength: 256,
      kdf: "PBKDF2-SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
    },
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  };
}

export async function decryptLocalBackup(encrypted: EncryptedLocalBackup, password: string): Promise<LocalBackupPayload> {
  if ((encrypted.format !== ENCRYPTED_BACKUP_FORMAT && encrypted.format !== LEGACY_ENCRYPTED_BACKUP_FORMAT) || (encrypted.version !== 1 && encrypted.version !== 2 && encrypted.version !== BACKUP_VERSION)) {
    throw new Error("BACKUP_FORMAT_UNSUPPORTED");
  }

  const salt = base64ToBytes(encrypted.encryption.salt);
  const iv = base64ToBytes(encrypted.encryption.iv);
  const key = await deriveBackupKey(password, salt, "decrypt");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    base64ToBytes(encrypted.ciphertext),
  );
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as LocalBackupPayload;

  if ((parsed.format !== BACKUP_FORMAT && parsed.format !== LEGACY_BACKUP_FORMAT) || parsed.version !== encrypted.version) {
    throw new Error("BACKUP_FORMAT_UNSUPPORTED");
  }

  return { ...parsed, format: BACKUP_FORMAT };
}

export function backupFileName(exportedAt: string) {
  const timestamp = exportedAt.replace(/[:.]/g, "-");
  return `bebestat-device-backup-${timestamp}.bebestat-backup`;
}
