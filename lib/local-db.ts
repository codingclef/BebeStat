import Dexie, { type EntityTable } from "dexie";
import type {
  Baby,
  CareEvent,
  DiaperDetail,
  FeedingDetail,
  FeedingSegment,
  LocalAppState,
  LocalMutation,
} from "./domain";

export class HaruwaDatabase extends Dexie {
  babies!: EntityTable<Baby, "id">;
  careEvents!: EntityTable<CareEvent, "id">;
  feedingDetails!: EntityTable<FeedingDetail, "eventId">;
  feedingSegments!: EntityTable<FeedingSegment, "id">;
  diaperDetails!: EntityTable<DiaperDetail, "eventId">;
  appState!: EntityTable<LocalAppState, "scopeId">;
  localMutations!: EntityTable<LocalMutation, "id">;

  constructor(name = "haruwa-local") {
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
  }
}

let database: HaruwaDatabase | null = null;

export function getHaruwaDatabase() {
  if (typeof window === "undefined") throw new Error("HARUWA local database is only available in the browser");
  database ??= new HaruwaDatabase();
  return database;
}
