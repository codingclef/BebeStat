import Dexie, { type EntityTable, type Table } from "dexie";
import type { FamilyChildPhotoCache } from "./child-photo-cache";
import type { DeviceChildPhoto } from "./child-photo-device";
import type {
  Baby,
  BabyFeedingInterval,
  CareEvent,
  DiaperDetail,
  FeedingDetail,
  FeedingIntervalKind,
  FeedingSegment,
  LocalAppState,
  LocalConflict,
  LocalMutation,
  LocalSyncState,
  MeasurementDetail,
  HealthObservationItem,
  SupplementPreset,
} from "./domain";

export class BebeStatDatabase extends Dexie {
  babies!: EntityTable<Baby, "id">;
  feedingIntervals!: Table<BabyFeedingInterval, [string, FeedingIntervalKind]>;
  careEvents!: EntityTable<CareEvent, "id">;
  feedingDetails!: EntityTable<FeedingDetail, "eventId">;
  feedingSegments!: EntityTable<FeedingSegment, "id">;
  diaperDetails!: EntityTable<DiaperDetail, "eventId">;
  appState!: EntityTable<LocalAppState, "scopeId">;
  localMutations!: EntityTable<LocalMutation, "id">;
  syncStates!: EntityTable<LocalSyncState, "scopeId">;
  localConflicts!: EntityTable<LocalConflict, "id">;
  measurementDetails!: EntityTable<MeasurementDetail, "eventId">;
  extraCareEvents!: EntityTable<CareEvent, "id">;
  extraMutations!: EntityTable<LocalMutation, "id">;
  supplementPresets!: EntityTable<SupplementPreset, "id">;
  solidFoodEvents!: EntityTable<CareEvent, "id">;
  solidFoodMutations!: EntityTable<LocalMutation, "id">;
  solidFoodPresets!: EntityTable<SupplementPreset, "id">;
  healthObservationItems!: EntityTable<HealthObservationItem, "id">;
  storageMigrations!: Table<string, string>;
  deviceChildPhotos!: EntityTable<DeviceChildPhoto, "babyId">;
  familyChildPhotoCache!: Table<FamilyChildPhotoCache, [string, string]>;

  constructor(name = "bebestat-local") {
    super(name);
    this.version(1).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      careEvents: "id, [scopeId+babyId], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingDetails: "eventId, method",
      feedingSegments: "id, eventId, [eventId+sequence]",
      diaperDetails: "eventId",
      appState: "scopeId",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
    });
    this.version(2).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      careEvents: "id, [scopeId+babyId], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingDetails: "eventId, method",
      feedingSegments: "id, eventId, [eventId+sequence]",
      diaperDetails: "eventId",
      appState: "scopeId",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
      syncStates: "scopeId, status, lastSuccessfulSyncAt",
      localConflicts: "id, [scopeId+createdAt], entityId, entityType, resolvedAt",
    }).upgrade(async (transaction) => {
      await transaction.table("babies").toCollection().modify((baby) => {
        if (typeof baby.version !== "number") baby.version = 1;
      });
    });
    this.version(3).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      careEvents: "id, [scopeId+babyId], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingDetails: "eventId, method",
      feedingSegments: "id, eventId, [eventId+sequence]",
      diaperDetails: "eventId",
      measurementDetails: "eventId, kind",
      healthObservationItems: "id, eventId, code",
      appState: "scopeId",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
      syncStates: "scopeId, status, lastSuccessfulSyncAt",
      localConflicts: "id, [scopeId+createdAt], entityId, entityType, resolvedAt",
    });
    this.version(4).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      careEvents: "id, [scopeId+babyId], [scopeId+occurredAt], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingDetails: "eventId, method",
      feedingSegments: "id, eventId, [eventId+sequence]",
      diaperDetails: "eventId",
      measurementDetails: "eventId, kind",
      healthObservationItems: "id, eventId, code",
      appState: "scopeId",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
      syncStates: "scopeId, status, lastSuccessfulSyncAt",
      localConflicts: "id, [scopeId+createdAt], entityId, entityType, resolvedAt",
    });
    this.version(5).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      careEvents: "id, [scopeId+babyId], [scopeId+occurredAt], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingDetails: "eventId, method",
      feedingSegments: "id, eventId, [eventId+sequence]",
      diaperDetails: "eventId",
      measurementDetails: "eventId, kind",
      healthObservationItems: "id, eventId, code",
      appState: "scopeId",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
      syncStates: "scopeId, status, lastSuccessfulSyncAt",
      localConflicts: "id, [scopeId+createdAt], entityId, entityType, resolvedAt",
    }).upgrade(async (transaction) => {
      await transaction.table("careEvents").toCollection().modify((event) => {
        if (!("createdBy" in event)) event.createdBy = null;
        if (!("updatedBy" in event)) event.updatedBy = null;
      });
      // Server rows already contain creator/editor UUIDs. Rewind only the
      // incremental read cursor once so existing local rows receive them via
      // the normal bounded pull path; no mutation or extra sync trigger is made.
      await transaction.table("syncStates").toCollection().modify((state) => {
        state.lastPulledUpdatedAt = null;
        state.lastPulledId = null;
      });
    });
    this.version(6).stores({
      babies: "id, scopeId, birthDate, updatedAt, archivedAt",
      careEvents: "id, [scopeId+babyId], [scopeId+occurredAt], [babyId+occurredAt], eventType, updatedAt, deletedAt",
      feedingDetails: "eventId, method",
      feedingSegments: "id, eventId, [eventId+sequence]",
      diaperDetails: "eventId",
      measurementDetails: "eventId, kind",
      healthObservationItems: "id, eventId, code",
      appState: "scopeId",
      localMutations: "id, [scopeId+createdAt], entityId, entityType, operation",
      syncStates: "scopeId, status, lastSuccessfulSyncAt",
      localConflicts: "id, [scopeId+createdAt], entityId, entityType, resolvedAt",
    }).upgrade(async (transaction) => {
      await transaction.table("feedingDetails").toCollection().modify((detail) => {
        if (!("durationSeconds" in detail)) detail.durationSeconds = null;
      });
    });
    this.version(7).upgrade(async (transaction) => {
      // An older client may have pulled past an edit without retaining its classification.
      await transaction.table("syncStates").toCollection().modify((state) => {
        state.lastPulledUpdatedAt = null;
        state.lastPulledId = null;
      });
    });
    // Older open tabs can reopen a newer IndexedDB. Keep unknown rows and
    // queued writes outside the stores those versions interpret and mutate.
    this.version(8).stores({
      extraCareEvents: "id, scopeId, [scopeId+occurredAt], [babyId+occurredAt], [scopeId+extra.weightG]",
      extraMutations: "id, scopeId, entityId",
      supplementPresets: "id, scopeId, [scopeId+babyId]",
    });
    this.version(9).stores({
      solidFoodEvents: "id, scopeId, [scopeId+occurredAt], [babyId+occurredAt]",
      solidFoodMutations: "id, scopeId, entityId",
      solidFoodPresets: "id, scopeId, [scopeId+babyId]",
    });
    this.version(10).stores({
      feedingIntervals: "[babyId+kind], scopeId",
    });
    if (name === "bebestat-local") this.version(11).stores({ storageMigrations: "" });
    this.version(12).stores({ deviceChildPhotos: "babyId" });
    this.version(13).stores({ familyChildPhotoCache: "[scopeId+babyId], scopeId, babyId" });
  }

  extraRecordStores(solidFood: boolean) {
    return solidFood
      ? { events: this.solidFoodEvents, mutations: this.solidFoodMutations, presets: this.solidFoodPresets }
      : { events: this.extraCareEvents, mutations: this.extraMutations, presets: this.supplementPresets };
  }
}
