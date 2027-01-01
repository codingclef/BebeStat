import Dexie, { type EntityTable } from "dexie";
import type {
  ActiveTimer,
  Baby,
  BabySex,
  CareEvent,
  CareSnapshot,
  CreateBabyInput,
  DiaperDetail,
  FeedingSegment,
  ExtraRecord,
  FeedingIntervalChanges,
  SupplementPreset,
  LocalAppState,
  LocalMutation,
  MeasurementDetail,
  HealthObservationItem,
  RecordBottleInput,
  RecordDiaperInput,
  RecordMeasurementInput,
  RecordObservationInput,
  SleepKind,
  UpdateBabyInput,
  UpdateEventInput,
} from "./domain";
import { createUuidV7, isBabySex, LOCAL_SCOPE_ID, nowIso } from "./domain";
import { BebeStatDatabase } from "./local-db";
import { isMeasurementValueValid, LOCAL_VALIDATION_ERROR_PREFIX, measurementValueError } from "./measurement-validation";
import { MAX_FUTURE_EVENT_MS } from "./care-validation";
import { isBottleFeedingDurationValid } from "./bottle-duration";
import { hasValidSleepKind, isSleepKind, sleepKindEditTime } from "./sleep-kind";
import { extraStorageVersion, requireExtraStorage } from "./extra-storage";
import { DEFAULT_FEEDING_INTERVALS, FEEDING_INTERVAL_KEYS, isFeedingIntervalMinutes, isStoredFeedingIntervalMinutes } from "./next-feeding";
import { blockedExtraEventDraft, blockedPresetDraft, cleanSupplementName, DUPLICATE_SUPPLEMENT_NAME, isExtraEventType, isExtraRecord, isSolidFoodNote, isSupplementName, latestExtraEdit, nextExtraEditTime } from "./extra-record";
import { recordingIncompleteEventRange } from "./recording-quality";
import { breastFeedingLimitReachedAt, localDateKey, TOKYO_DAY_MS } from "./time";

const DEFAULT_SNAPSHOT_HISTORY_DAYS = 120;

// A first-night sleep may start the day before the chart and overlap an earlier 24h marker.
const WEEK_CONTEXT_MS = 2 * TOKYO_DAY_MS;
export function needsWeekHistory(from: number, deviceNow: number) {
  return from - WEEK_CONTEXT_MS < deviceNow - DEFAULT_SNAPSHOT_HISTORY_DAYS * TOKYO_DAY_MS;
}

function assertEventTimestamp(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new Error("Event time is invalid");
  if (timestamp > Date.now() + MAX_FUTURE_EVENT_MS) throw new Error("Event time cannot be more than five minutes in the future");
}

function assertBottleAmounts(input: Pick<RecordBottleInput, "amountKnown" | "consumedMl" | "offeredMl">) {
  const consumedIsValid = input.amountKnown
    ? input.consumedMl !== null && Number.isFinite(input.consumedMl) && input.consumedMl >= 0 && input.consumedMl <= 9_999.9
    : input.consumedMl === null;
  const offeredIsValid = input.offeredMl === undefined || input.offeredMl === null || (Number.isFinite(input.offeredMl) && input.offeredMl >= 0 && input.offeredMl <= 9_999.9);
  if (!consumedIsValid || !offeredIsValid) throw new Error("Bottle amounts must be finite and zero or greater");
}

function assertBottleDuration(input: Pick<RecordBottleInput, "durationSeconds">) {
  if (!isBottleFeedingDurationValid(input.durationSeconds)) {
    throw new Error("Bottle feeding duration must be between one second and six hours");
  }
}

function assertNote(note: string | null | undefined) {
  if ((note?.length ?? 0) > 2_000) throw new Error("A record note cannot exceed 2,000 characters");
}

function assertValidBirthDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error("Birth date is invalid");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) {
    throw new Error("Birth date is invalid");
  }
  if (value > localDateKey(Date.now())) throw new Error("Birth date cannot be in the future");
}

function normalizeBabySex(value: BabySex | null | undefined): BabySex | null {
  if (value === undefined || value === null) return null;
  if (!isBabySex(value)) throw new Error("Baby sex is invalid");
  return value;
}

function normalizeBirthTime(value: string | null | undefined) {
  if (!value) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Birth time is invalid");
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error("Birth time is invalid");
  return value;
}

export type TimelineSnapshot = Pick<CareSnapshot, "events" | "feedingDetails" | "feedingSegments" | "diaperDetails" | "measurementDetails" | "healthObservationItems"> & {
  hasOlder: boolean;
};

function mutation(
  scopeId: string,
  entityId: string,
  operation: LocalMutation["operation"],
  entityType: LocalMutation["entityType"],
  payload: unknown,
  baseVersion: number | null,
): LocalMutation {
  return {
    id: createUuidV7(),
    scopeId,
    entityId,
    operation,
    entityType,
    payload,
    baseVersion,
    createdAt: nowIso(),
    attempts: 0,
    lastError: null,
  };
}

async function nextSequence(table: EntityTable<FeedingSegment, "id">, eventId: string) {
  const segments = await table.where("eventId").equals(eventId).toArray();
  return segments.reduce((highest, segment) => Math.max(highest, segment.sequence), 0) + 1;
}

export async function clearRejectedPresetsForArchivedBaby(db: BebeStatDatabase, baby: Baby) {
  await Promise.all([db.extraMutations, db.solidFoodMutations].map(async (table) => {
    const edits = await table.where("scopeId").equals(baby.scopeId)
      .filter((edit) => (edit.entityType === "SUPPLEMENT_PRESET" || edit.entityType === "SOLID_FOOD_PRESET")
        && (edit.payload as SupplementPreset | null)?.babyId === baby.id).toArray();
    const groups = new Map<string, LocalMutation[]>();
    for (const edit of edits) {
      const group = groups.get(edit.entityId) ?? [];
      group.push(edit);
      groups.set(edit.entityId, group);
    }
    await table.bulkDelete([...groups.values()].flatMap((group) =>
      blockedPresetDraft(latestExtraEdit(group)) ? group.map(({ id }) => id) : []));
  }));
}

export class CareRepository {
  private readonly feedingTimerOperationTails = new Map<string, Promise<void>>();

  constructor(
    private readonly db: BebeStatDatabase,
    private readonly scopeId = LOCAL_SCOPE_ID,
    private readonly actorId: string | null = null,
  ) {}

  private actorFields() {
    return { createdBy: this.actorId, updatedBy: this.actorId };
  }

  private editedBy(event: CareEvent) {
    return this.actorId ?? event.updatedBy ?? null;
  }

  private enqueueFeedingTimerOperation<T>(eventId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.feedingTimerOperationTails.get(eventId) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(operation);
    const tail = result.then(() => undefined, () => undefined);
    this.feedingTimerOperationTails.set(eventId, tail);
    return result.finally(() => {
      if (this.feedingTimerOperationTails.get(eventId) === tail) {
        this.feedingTimerOperationTails.delete(eventId);
      }
    });
  }

  private async editTimestamp() {
    const syncState = await this.db.syncStates.get(this.scopeId);
    const offset = Number.isFinite(syncState?.serverClockOffsetMs) ? syncState?.serverClockOffsetMs ?? 0 : 0;
    return new Date(Date.now() + offset).toISOString();
  }

  static async adoptLocalScope(db: BebeStatDatabase, targetScopeId: string) {
    if (targetScopeId === LOCAL_SCOPE_ID) return;
    const storageVersion = await extraStorageVersion(targetScopeId);
    await db.transaction("rw", [db.babies, db.deviceChildPhotos, db.familyChildPhotoCache, db.careEvents, db.appState, db.localMutations, db.extraCareEvents, db.extraMutations, db.supplementPresets,
      db.solidFoodEvents, db.solidFoodMutations, db.solidFoodPresets], async () => {
      await db.familyChildPhotoCache.where("scopeId").equals(LOCAL_SCOPE_ID).delete();
      const targetState = await db.appState.get(targetScopeId);
      const sourceState = await db.appState.get(LOCAL_SCOPE_ID);
      if (!targetState && sourceState) {
        const [babies, events, mutations] = await Promise.all([
          db.babies.where("scopeId").equals(LOCAL_SCOPE_ID).toArray(),
          db.careEvents.where("scopeId").equals(LOCAL_SCOPE_ID).toArray(),
          db.localMutations.where("scopeId").equals(LOCAL_SCOPE_ID).toArray(),
        ]);
        const adoptedBabyIds = babies.map(({ id }) => id);
        await db.deviceChildPhotos.bulkDelete(adoptedBabyIds);
        if (adoptedBabyIds.length > 0) await db.familyChildPhotoCache.where("babyId").anyOf(adoptedBabyIds).delete();
        await db.babies.bulkPut(babies.map((baby) => ({ ...baby, scopeId: targetScopeId })));
        await db.careEvents.bulkPut(events.map((event) => ({ ...event, scopeId: targetScopeId })));
        await db.localMutations.bulkPut(mutations.map((item) => ({ ...item, scopeId: targetScopeId })));
        await db.appState.put({ ...sourceState, scopeId: targetScopeId });
        await db.appState.delete(LOCAL_SCOPE_ID);
      }
      if (!storageVersion) return;
      const eligible = new Set(await db.babies.where("scopeId").equals(targetScopeId).primaryKeys());
      const stores = [db.extraRecordStores(false)];
      if (storageVersion >= 9) stores.push(db.extraRecordStores(true));
      for (const { events, presets, mutations } of stores) {
        const [localEvents, localPresets] = await Promise.all([
          events.where("scopeId").equals(LOCAL_SCOPE_ID).filter((event) => eligible.has(event.babyId)).toArray(),
          presets.where("scopeId").equals(LOCAL_SCOPE_ID).filter((preset) => eligible.has(preset.babyId)).toArray(),
        ]);
        const ids = new Set([...localEvents, ...localPresets].map(({ id }) => id));
        const edits = await mutations.where("scopeId").equals(LOCAL_SCOPE_ID).filter((edit) => ids.has(edit.entityId)).toArray();
        await events.bulkPut(localEvents.map((event) => ({ ...event, scopeId: targetScopeId })));
        await presets.bulkPut(localPresets.map((preset) => ({ ...preset, scopeId: targetScopeId })));
        await mutations.bulkPut(edits.map((edit) => ({ ...edit, scopeId: targetScopeId })));
      }
    });
    if (storageVersion >= 10) await CareRepository.adoptLocalFeedingIntervals(db, targetScopeId);
  }

  static async adoptLocalFeedingIntervals(db: BebeStatDatabase, scopeId: string) {
    if (scopeId === LOCAL_SCOPE_ID) return;
    await db.transaction("rw", [db.appState, db.babies, db.feedingIntervals], async () => {
      if (!await db.appState.get(scopeId)) return;
      const source = await db.feedingIntervals.where("scopeId").equals(LOCAL_SCOPE_ID).toArray();
      if (source.length === 0) return;
      const babies = await db.babies.bulkGet(source.map((interval) => interval.babyId));
      await db.feedingIntervals.bulkPut(source.flatMap(({ saved, ...interval }, index) => {
        const baby = babies[index];
        if (!saved || baby?.scopeId !== scopeId || baby.archivedAt) return [];
        return [{ ...interval, scopeId, saved: null, pending: { ...saved, initializeOnly: true } }];
      }));
    });
  }

  static async assertScopeHasNoPendingRecords(db: BebeStatDatabase, scopeId: string) {
    const scopedBabies = await db.babies.where("scopeId").equals(scopeId).toArray();
    const activeBabyIds = new Set(scopedBabies.filter((baby) => !baby.archivedAt).map((baby) => baby.id));
    const adoptedIntervals = db.feedingIntervals.where("scopeId").equals(LOCAL_SCOPE_ID);
    const pending = await Promise.all([
      db.localMutations.where("scopeId").equals(scopeId).count(),
      db.extraMutations.where("scopeId").equals(scopeId).count(),
      db.solidFoodMutations.where("scopeId").equals(scopeId).count(),
      db.feedingIntervals.where("scopeId").equals(scopeId).filter((interval) => interval.pending !== null).count(),
      scopeId === LOCAL_SCOPE_ID ? 0 : adoptedIntervals.clone().filter((interval) => interval.saved !== null && activeBabyIds.has(interval.babyId)).count(),
    ]);
    if (pending.some(Boolean)) throw new Error("동기화 대기 기록이 있어 로그아웃할 수 없어요");
  }

  static async purgeScope(db: BebeStatDatabase, scopeId: string) {
    await db.transaction("rw", [db.babies, db.deviceChildPhotos, db.familyChildPhotoCache, db.feedingIntervals, db.careEvents, db.feedingDetails, db.feedingSegments, db.diaperDetails, db.measurementDetails, db.healthObservationItems, db.appState, db.localMutations, db.syncStates, db.localConflicts, db.extraCareEvents, db.extraMutations, db.supplementPresets,
      db.solidFoodEvents, db.solidFoodMutations, db.solidFoodPresets], async () => {
      await CareRepository.assertScopeHasNoPendingRecords(db, scopeId);
      const scopedBabies = await db.babies.where("scopeId").equals(scopeId).toArray();
      const adoptedIntervals = db.feedingIntervals.where("scopeId").equals(LOCAL_SCOPE_ID);
      const eventIds = await db.careEvents.where("scopeId").equals(scopeId).primaryKeys();
      if (eventIds.length > 0) {
        await db.feedingDetails.where("eventId").anyOf(eventIds).delete();
        await db.feedingSegments.where("eventId").anyOf(eventIds).delete();
        await db.diaperDetails.where("eventId").anyOf(eventIds).delete();
        await db.measurementDetails.where("eventId").anyOf(eventIds).delete();
        await db.healthObservationItems.where("eventId").anyOf(eventIds).delete();
      }
      await db.extraCareEvents.where("scopeId").equals(scopeId).delete();
      await db.extraMutations.where("scopeId").equals(scopeId).delete();
      await db.supplementPresets.where("scopeId").equals(scopeId).delete();
      await db.solidFoodEvents.where("scopeId").equals(scopeId).delete();
      await db.solidFoodMutations.where("scopeId").equals(scopeId).delete();
      await db.solidFoodPresets.where("scopeId").equals(scopeId).delete();
      await db.careEvents.where("scopeId").equals(scopeId).delete();
      await db.deviceChildPhotos.bulkDelete(scopedBabies.map(({ id }) => id));
      await db.familyChildPhotoCache.where("scopeId").equals(scopeId).delete();
      await db.babies.where("scopeId").equals(scopeId).delete();
      await db.feedingIntervals.where("scopeId").equals(scopeId).delete();
      if (scopeId !== LOCAL_SCOPE_ID) {
        const babyIds = new Set(scopedBabies.map((baby) => baby.id));
        await adoptedIntervals.filter((interval) => babyIds.has(interval.babyId)).delete();
      }
      await db.localMutations.where("scopeId").equals(scopeId).delete();
      await db.localConflicts.where("scopeId").equals(scopeId).delete();
      await db.syncStates.delete(scopeId);
      await db.appState.delete(scopeId);
    });
  }

  async initialize() {
    await this.appState();
    if (this.scopeId !== LOCAL_SCOPE_ID) await CareRepository.adoptLocalScope(this.db, this.scopeId);
  }

  private async appState(): Promise<LocalAppState> {
    const existing = await this.db.appState.get(this.scopeId);
    if (existing) return existing;
    const timestamp = nowIso();
    const state: LocalAppState = {
      scopeId: this.scopeId,
      activeBabyId: null,
      activeTimers: [],
      deviceId: createUuidV7(),
      updatedAt: timestamp,
    };
    await this.db.appState.put(state);
    return state;
  }

  private async detailsForEvents(events: CareEvent[]) {
    const eventIds = events.map((event) => event.id);
    const [feedingDetails, feedingSegments, diaperDetails, measurementDetails, healthObservationItems] = eventIds.length === 0
      ? [[], [], [], [], []]
      : await Promise.all([
          this.db.feedingDetails.where("eventId").anyOf(eventIds).toArray(),
          this.db.feedingSegments.where("eventId").anyOf(eventIds).sortBy("sequence"),
          this.db.diaperDetails.where("eventId").anyOf(eventIds).toArray(),
          this.db.measurementDetails.where("eventId").anyOf(eventIds).toArray(),
          this.db.healthObservationItems.where("eventId").anyOf(eventIds).toArray(),
        ]);
    return { feedingDetails, feedingSegments, diaperDetails, measurementDetails, healthObservationItems };
  }

  private async blockedExtraEventDrafts(babyId: string) {
    const queues = await Promise.all([this.db.extraMutations, this.db.solidFoodMutations].map((table) =>
      table.where("scopeId").equals(this.scopeId)
        .filter((edit) => edit.entityType === "CARE_EVENT" && (edit.payload as { event?: CareEvent } | null)?.event?.babyId === babyId)
        .toArray()));
    return this.extraQueueStates(queues.flat()).flatMap((edit) => {
      const draft = blockedExtraEventDraft(edit);
      return draft ? [{ ...draft, scopeId: this.scopeId }] : [];
    });
  }

  private extraQueueStates(queue: LocalMutation[]) {
    const latest = new Map<string, LocalMutation>();
    for (const edit of queue) {
      const previous = latest.get(edit.entityId);
      latest.set(edit.entityId, previous ? latestExtraEdit([previous, edit])! : edit);
    }
    return [...latest.values()];
  }

  async weeklySnapshot(babyId: string, from: number, includeRecords: boolean): Promise<TimelineSnapshot> {
    const drafts = await this.blockedExtraEventDrafts(babyId);
    const draftIds = new Set(drafts.map(({ id }) => id));
    const visible = (event: CareEvent) => event.scopeId === this.scopeId && !event.deletedAt
      && event.eventType !== "MEASUREMENT" && event.eventType !== "GROWTH";
    const matches = (event: CareEvent) => visible(event) && !draftIds.has(event.id);
    const stores = [this.db.careEvents, this.db.extraCareEvents, this.db.solidFoodEvents];
    // Remote UTC offsets and local ISO strings can sort differently at midnight.
    const iso = (at: number) => new Date(at).toISOString();
    const older = await Promise.all(stores.map((table) => table.where("[babyId+occurredAt]")
      .between([babyId, Dexie.minKey], [babyId, iso(from + TOKYO_DAY_MS)])
      .filter((event) => matches(event) && event.eventType !== "OBSERVATION" && Date.parse(event.occurredAt) < from).first()));
    let hasOlder = older.some(Boolean) || drafts.some((event) => visible(event) && Date.parse(event.occurredAt) < from);
    if (!hasOlder) {
      // Ordinary observations are not visible in this chart. Legacy markers end at occurredAt.
      const markers = await this.db.healthObservationItems.where("code").equals("RECORDING_INCOMPLETE").toArray();
      const ids = new Set(markers.map(({ eventId }) => eventId));
      if (ids.size) {
        hasOlder = Boolean(await this.db.careEvents.where("[babyId+occurredAt]")
          .between([babyId, Dexie.minKey], [babyId, iso(from + 2 * TOKYO_DAY_MS)])
          .filter((event) => matches(event) && ids.has(event.id)
            && (recordingIncompleteEventRange(event)?.start ?? Infinity) < from).first());
      }
    }
    if (!includeRecords) return { hasOlder, events: [], ...await this.detailsForEvents([]) };

    const lower = from - WEEK_CONTEXT_MS;
    const end = from + 7 * TOKYO_DAY_MS;
    const upper = end + TOKYO_DAY_MS;
    const inPage = (event: CareEvent) => {
      const at = Date.parse(event.occurredAt);
      return at >= lower && at < upper;
    };
    const pages = await Promise.all(stores.map((table) => table.where("[babyId+occurredAt]")
      .between([babyId, iso(lower - TOKYO_DAY_MS)], [babyId, iso(upper + TOKYO_DAY_MS)])
      .filter((event) => matches(event) && inPage(event)).toArray()));
    const core = pages[0];
    if (older[0] && Date.parse(older[0].occurredAt) < lower) {
      const previous = async (type: "FEEDING" | "SLEEP") => {
        // Avoid a reverse scan on devices without any records of this kind.
        if (!await this.db.careEvents.where("eventType").equals(type).count()) return;
        return this.db.careEvents.where("[babyId+occurredAt]")
          .between([babyId, Dexie.minKey], [babyId, iso(lower + TOKYO_DAY_MS)]).reverse()
          .filter((event) => event.eventType === type && matches(event) && Date.parse(event.occurredAt) < lower).first();
      };
      const feedings = core.filter((event) => event.eventType === "FEEDING" && Date.parse(event.occurredAt) < end);
      if (feedings.length && !feedings.some((event) => Date.parse(event.occurredAt) < from)) {
        const feeding = await previous("FEEDING");
        if (feeding) core.push(feeding);
      }
      const sleep = await previous("SLEEP");
      if (sleep && (!sleep.endedAt || Date.parse(sleep.endedAt) >= from)) core.push(sleep);
    }
    const events = [...pages.flat(), ...drafts.filter((event) => visible(event) && inPage(event))];
    return { hasOlder, events, ...await this.detailsForEvents(core) };
  }

  async timelineSnapshot(babyId: string, from: number, eventType: CareEvent["eventType"] | null): Promise<TimelineSnapshot> {
    const fromIso = new Date(from).toISOString();
    const matches = (event: CareEvent) => event.scopeId === this.scopeId && !event.deletedAt
      && (!eventType || event.eventType === eventType || (eventType === "MEASUREMENT" && event.eventType === "GROWTH"));
    const stores = [this.db.careEvents, this.db.extraCareEvents, this.db.solidFoodEvents];
    const [pages, older, drafts] = await Promise.all([
      Promise.all(stores.map((table) => table.where("[babyId+occurredAt]")
        .between([babyId, fromIso], [babyId, Dexie.maxKey], true, true).filter(matches).toArray())),
      Promise.all(stores.map((table) => table.where("[babyId+occurredAt]")
        .between([babyId, Dexie.minKey], [babyId, fromIso], true, false).filter(matches).first())),
      this.blockedExtraEventDrafts(babyId),
    ]);
    const draftIds = new Set(drafts.map(({ id }) => id));
    const events = [...pages[0], ...pages.slice(1).flat().filter((event) => !draftIds.has(event.id)),
      ...drafts.filter((event) => matches(event) && event.occurredAt >= fromIso)]
      .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
    return { events, ...await this.detailsForEvents(pages[0]),
      hasOlder: older.some(Boolean) || drafts.some((event) => matches(event) && event.occurredAt < fromIso) };
  }

  async snapshot(historyDays = DEFAULT_SNAPSHOT_HISTORY_DAYS): Promise<CareSnapshot> {
    const cutoffIso = new Date(Date.now() - historyDays * 86_400_000).toISOString();
    const [babies, feedingIntervals, storedState, events, backdatedOpenSleeps, syncState, pendingMutations, conflictCount,
      extras, olderGrowth, extraEdits, supplementPresets, foodEvents, foodEdits, foodPresets] = await Promise.all([
      this.db.babies.where("scopeId").equals(this.scopeId).filter((baby) => !baby.archivedAt).sortBy("createdAt"),
      this.db.feedingIntervals.where("scopeId").equals(this.scopeId).toArray(),
      this.db.appState.get(this.scopeId),
      this.db.careEvents.where("[scopeId+occurredAt]").between([this.scopeId, cutoffIso], [this.scopeId, Dexie.maxKey], true, true).filter((event) => !event.deletedAt).toArray(),
      this.db.careEvents.where("updatedAt").aboveOrEqual(cutoffIso)
        .filter((event) => event.scopeId === this.scopeId && event.eventType === "SLEEP" && !event.endedAt && !event.deletedAt && event.occurredAt < cutoffIso).toArray(),
      this.db.syncStates.get(this.scopeId),
      this.db.localMutations.where("scopeId").equals(this.scopeId).toArray(),
      this.db.localConflicts.where("scopeId").equals(this.scopeId).filter((conflict) => !conflict.resolvedAt).count(),
      this.db.extraCareEvents.where("[scopeId+occurredAt]").between([this.scopeId, cutoffIso], [this.scopeId, Dexie.maxKey], true, true).filter((event) => !event.deletedAt).toArray(),
      this.db.extraCareEvents.where("[scopeId+occurredAt]").between([this.scopeId, Dexie.minKey], [this.scopeId, cutoffIso], true, false)
        .filter((event) => !event.deletedAt && event.eventType === "GROWTH").toArray(),
      this.db.extraMutations.where("scopeId").equals(this.scopeId).sortBy("createdAt"),
      this.db.supplementPresets.where("scopeId").equals(this.scopeId).filter((preset) => !preset.archivedAt).sortBy("createdAt"),
      this.db.solidFoodEvents.where("[scopeId+occurredAt]").between([this.scopeId, cutoffIso], [this.scopeId, Dexie.maxKey], true, true).filter((event) => !event.deletedAt).toArray(),
      this.db.solidFoodMutations.where("scopeId").equals(this.scopeId).toArray(),
      this.db.solidFoodPresets.where("scopeId").equals(this.scopeId).filter((preset) => !preset.archivedAt).sortBy("createdAt"),
    ]);
    if (!storedState) throw new Error("Local app state is not initialized");
    const state = storedState;
    const loadedIds = new Set(events.map((event) => event.id));
    const alwaysIncludedIds = new Set(state.activeTimers.map((timer) => timer.eventId));
    pendingMutations
      .filter((item) => item.entityType === "CARE_EVENT" && item.lastError?.startsWith(LOCAL_VALIDATION_ERROR_PREFIX))
      .forEach((item) => alwaysIncludedIds.add(item.entityId));
    const weightDetailRows = await this.db.measurementDetails.where("kind").equals("WEIGHT").toArray();
    weightDetailRows.forEach((detail) => alwaysIncludedIds.add(detail.eventId));
    const alwaysIncludedEvents = await this.db.careEvents.bulkGet([...alwaysIncludedIds]);
    for (const event of [...alwaysIncludedEvents, ...backdatedOpenSleeps]) {
      if (event && event.scopeId === this.scopeId && !event.deletedAt && !loadedIds.has(event.id)) {
        loadedIds.add(event.id);
        events.push(event);
      }
    }
    const { feedingDetails, feedingSegments, diaperDetails, measurementDetails, healthObservationItems } = await this.detailsForEvents(events);
    const blocked = this.extraQueueStates([...extraEdits, ...foodEdits]).filter((edit) => edit.lastError?.startsWith(LOCAL_VALIDATION_ERROR_PREFIX));
    const drafts = blocked.flatMap((edit) => {
      const draft = blockedExtraEventDraft(edit);
      return draft ? [{ ...draft, scopeId: this.scopeId }] : [];
    });
    const draftIds = new Set(drafts.map(({ id }) => id));
    events.push(...[...extras, ...olderGrowth, ...foodEvents].filter((event) => !draftIds.has(event.id)), ...drafts.filter((event) => !event.deletedAt));
    events.sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
    const validBabyIds = new Set(babies.map((baby) => baby.id));
    const visiblePresets = new Map(supplementPresets.map((preset) => [preset.id, preset]));
    const visibleFoodPresets = new Map(foodPresets.map((preset) => [preset.id, preset]));
    for (const edit of blocked) {
      const draft = blockedPresetDraft(edit);
      if (draft && !draft.archivedAt && draft.scopeId === this.scopeId) {
        const list = edit.entityType === "SOLID_FOOD_PRESET" ? visibleFoodPresets : visiblePresets;
        list.set(draft.id, draft);
      }
    }
    const activeBabyId = state.activeBabyId && validBabyIds.has(state.activeBabyId)
      ? state.activeBabyId
      : babies[0]?.id ?? null;
    return {
      babies,
      feedingIntervals: feedingIntervals.filter((interval) => validBabyIds.has(interval.babyId)),
      activeBabyId,
      activeTimers: state.activeTimers.filter((timer) => validBabyIds.has(timer.babyId)),
      events,
      feedingDetails,
      feedingSegments,
      diaperDetails,
      measurementDetails,
      healthObservationItems,
      syncState: syncState ?? null,
      supplementPresets: [...visiblePresets.values()].filter((preset) => validBabyIds.has(preset.babyId)),
      solidFoodPresets: [...visibleFoodPresets.values()].filter((preset) => validBabyIds.has(preset.babyId)),
      blockedPresetIds: blocked.filter((edit) => edit.entityType === "SUPPLEMENT_PRESET" || edit.entityType === "SOLID_FOOD_PRESET").map((edit) => edit.entityId),
      pendingCount: pendingMutations.length + extraEdits.length + foodEdits.length + feedingIntervals.filter((interval) => interval.pending !== null).length,
      blockedExtraEventIds: blocked.filter((edit) => edit.entityType === "CARE_EVENT").map((edit) => edit.entityId),
      blockedCount: blocked.filter((edit) => edit.entityType === "CARE_EVENT").length + new Set(pendingMutations.filter((item) => item.lastError?.startsWith(LOCAL_VALIDATION_ERROR_PREFIX)).map((item) => item.entityId)).size,
      conflictCount,
    };
  }

  async createBaby(input: CreateBabyInput) {
    const sex = normalizeBabySex(input.sex);
    const timestamp = await this.editTimestamp();
    const baby: Baby = {
      id: createUuidV7(),
      scopeId: this.scopeId,
      displayName: input.displayName.trim() || "아기 1",
      birthDate: input.birthDate,
      birthTime: input.birthTime || null,
      birthTimezone: "Asia/Tokyo",
      sex,
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };
    await this.db.transaction("rw", this.db.babies, this.db.appState, this.db.localMutations, async () => {
      const state = await this.appState();
      await this.db.babies.add(baby);
      await this.db.appState.put({ ...state, activeBabyId: baby.id, updatedAt: timestamp });
      await this.db.localMutations.add(mutation(this.scopeId, baby.id, "CREATE", "BABY", baby, null));
    });
    return baby;
  }

  async updateBaby(input: UpdateBabyInput) {
    assertValidBirthDate(input.birthDate);
    const birthTime = normalizeBirthTime(input.birthTime);
    const sexUpdate = input.sex === undefined ? undefined : normalizeBabySex(input.sex);
    const trimmedName = input.displayName.trim();
    if (trimmedName.length > 80) throw new Error("Baby name cannot exceed 80 characters");
    const timestamp = await this.editTimestamp();
    return this.db.transaction("rw", this.db.babies, this.db.localMutations, async () => {
      const baby = await this.db.babies.get(input.babyId);
      if (!baby || baby.scopeId !== this.scopeId || baby.archivedAt) throw new Error("Baby not found");
      const displayName = trimmedName || baby.displayName;
      if (displayName.length < 1 || displayName.length > 80) throw new Error("Baby name is invalid");
      const updatedBaby: Baby = {
        ...baby,
        displayName,
        birthDate: input.birthDate,
        birthTime,
        ...(sexUpdate !== undefined ? { sex: sexUpdate } : {}),
        version: baby.version + 1,
        updatedAt: timestamp,
      };
      await this.db.babies.put(updatedBaby);
      await this.db.localMutations.add(mutation(this.scopeId, baby.id, "UPDATE", "BABY", updatedBaby, baby.version));
      return updatedBaby;
    });
  }

  async setActiveBaby(babyId: string) {
    const baby = await this.db.babies.get(babyId);
    if (!baby || baby.scopeId !== this.scopeId || baby.archivedAt) throw new Error("Baby not found");
    const state = await this.appState();
    await this.db.appState.put({ ...state, activeBabyId: babyId, updatedAt: nowIso() });
  }

  async saveFeedingIntervals(babyId: string, changes: FeedingIntervalChanges) {
    if (await extraStorageVersion(this.scopeId) < 10) throw new Error("FEEDING_INTERVAL_APP_UPDATE");
    await CareRepository.adoptLocalFeedingIntervals(this.db, this.scopeId);
    const editedAt = Date.parse(await this.editTimestamp());
    await this.db.transaction("rw", this.db.babies, this.db.feedingIntervals, async () => {
      const baby = await this.db.babies.get(babyId);
      if (!baby || baby.scopeId !== this.scopeId || baby.archivedAt) throw new Error("Baby not found");
      for (const kind of ["BREAST_MILK", "FORMULA"] as const) {
        const change = changes[kind];
        if (change === undefined) continue;
        const row = await this.db.feedingIntervals.get([babyId, kind]);
        if (row && row.scopeId !== this.scopeId) throw new Error("Baby not found");
        const previous = row?.pending ?? row?.saved;
        const current = previous?.minutes ?? DEFAULT_FEEDING_INTERVALS[FEEDING_INTERVAL_KEYS[kind]];
        const initializeOnly = typeof change === "number";
        if (initializeOnly && previous) continue;
        const minutes = initializeOnly ? change : change(current, previous?.editId ?? null);
        if (initializeOnly ? !isStoredFeedingIntervalMinutes(minutes) : !isFeedingIntervalMinutes(minutes)) throw new Error("FEEDING_INTERVAL_INVALID");
        if (!initializeOnly && minutes === current && !row?.saveFailed) continue;
        const timestamp = previous ? Math.max(editedAt, Date.parse(previous.editedAt) + 1) : editedAt;
        const edit = { minutes, editedAt: new Date(timestamp).toISOString(), editId: createUuidV7() };
        const local = this.scopeId === LOCAL_SCOPE_ID;
        await this.db.feedingIntervals.put({ scopeId: this.scopeId, babyId, kind,
          saved: local ? edit : row?.saved ?? null,
          pending: local ? null : { ...edit, initializeOnly },
        });
      }
    });
  }

  async archiveBaby(babyId: string) {
    const [baby, activeBabies, state, pendingBabyMutation, activeSleep] = await Promise.all([
      this.db.babies.get(babyId),
      this.db.babies.where("scopeId").equals(this.scopeId).filter((item) => !item.archivedAt).toArray(),
      this.appState(),
      this.db.localMutations.where("entityId").equals(babyId).filter((item) => item.entityType === "BABY").first(),
      this.db.careEvents.where("scopeId").equals(this.scopeId).filter((event) => event.babyId === babyId && event.eventType === "SLEEP" && !event.endedAt && !event.deletedAt).first(),
    ]);
    if (!baby || baby.scopeId !== this.scopeId || baby.archivedAt) throw new Error("아이를 찾지 못했어요");
    if (activeBabies.length <= 1) throw new Error("마지막 아이는 삭제할 수 없어요");
    if (state.activeTimers.some((timer) => timer.babyId === babyId)) throw new Error("진행 중인 수유를 먼저 종료해주세요");
    if (activeSleep) throw new Error("진행 중인 수면을 먼저 종료해주세요");
    if (pendingBabyMutation) throw new Error("아이 정보 동기화가 끝난 뒤 삭제해주세요");

    const timestamp = await this.editTimestamp();
    const updatedBaby: Baby = {
      ...baby,
      archivedAt: timestamp,
      updatedAt: timestamp,
      version: baby.version + 1,
    };
    const nextActiveBabyId = state.activeBabyId === babyId
      ? activeBabies.find((item) => item.id !== babyId)?.id ?? null
      : state.activeBabyId;

    await this.db.transaction("rw", [this.db.babies, this.db.deviceChildPhotos, this.db.familyChildPhotoCache, this.db.appState, this.db.localMutations, this.db.extraMutations, this.db.solidFoodMutations], async () => {
      await this.db.babies.put(updatedBaby);
      await this.db.deviceChildPhotos.delete(babyId);
      await this.db.familyChildPhotoCache.where("babyId").equals(babyId).delete();
      await clearRejectedPresetsForArchivedBaby(this.db, updatedBaby);
      await this.db.appState.put({ ...state, activeBabyId: nextActiveBabyId, updatedAt: timestamp });
      await this.db.localMutations.add(mutation(this.scopeId, babyId, "DELETE", "BABY", updatedBaby, baby.version));
    });
    return updatedBaby;
  }

  async recordBottle(input: RecordBottleInput) {
    assertEventTimestamp(input.occurredAt);
    assertBottleAmounts(input);
    assertBottleDuration(input);
    const timestamp = await this.editTimestamp();
    const event: CareEvent = {
      id: createUuidV7(),
      scopeId: this.scopeId,
      babyId: input.babyId,
      eventType: "FEEDING",
      occurredAt: input.occurredAt,
      endedAt: null,
      note: null,
      ...this.actorFields(),
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
    };
    const detail = {
      eventId: event.id,
      method: "BOTTLE" as const,
      milkType: input.milkType ?? "FORMULA" as const,
      offeredMl: input.offeredMl ?? null,
      consumedMl: input.amountKnown ? input.consumedMl : null,
      amountKnown: input.amountKnown,
      durationSeconds: input.durationSeconds ?? null,
    };
    await this.db.transaction("rw", this.db.careEvents, this.db.feedingDetails, this.db.localMutations, async () => {
      await this.db.careEvents.add(event);
      await this.db.feedingDetails.add(detail);
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "CREATE", "CARE_EVENT", { event, detail }, null));
    });
    return event.id;
  }

  async recordDiaper(input: RecordDiaperInput) {
    assertEventTimestamp(input.occurredAt);
    if (!input.hasUrine && !input.hasStool) throw new Error("A diaper record needs urine or stool");
    const timestamp = await this.editTimestamp();
    const event: CareEvent = {
      id: createUuidV7(),
      scopeId: this.scopeId,
      babyId: input.babyId,
      eventType: "DIAPER",
      occurredAt: input.occurredAt,
      endedAt: null,
      note: null,
      ...this.actorFields(),
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
    };
    const detail: DiaperDetail = {
      eventId: event.id,
      hasUrine: input.hasUrine,
      hasStool: input.hasStool,
      urineAmount: input.hasUrine ? input.urineAmount ?? null : null,
      stoolAmount: input.hasStool ? input.stoolAmount ?? null : null,
      stoolColor: input.hasStool ? input.stoolColor ?? null : null,
      stoolConsistency: input.hasStool ? input.stoolConsistency ?? null : null,
    };
    await this.db.transaction("rw", this.db.careEvents, this.db.diaperDetails, this.db.localMutations, async () => {
      await this.db.careEvents.add(event);
      await this.db.diaperDetails.add(detail);
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "CREATE", "CARE_EVENT", { event, detail }, null));
    });
    return event.id;
  }

  async addToDiaper(eventId: string, kind: "urine" | "stool") {
    const timestamp = await this.editTimestamp();
    await this.db.transaction("rw", this.db.careEvents, this.db.diaperDetails, this.db.localMutations, async () => {
      const [event, detail] = await Promise.all([this.db.careEvents.get(eventId), this.db.diaperDetails.get(eventId)]);
      if (!event || !detail || event.scopeId !== this.scopeId || event.deletedAt) throw new Error("Diaper record not found");
      const updatedEvent = { ...event, version: event.version + 1, updatedAt: timestamp, updatedBy: this.editedBy(event) };
      const updatedDetail = { ...detail, hasUrine: detail.hasUrine || kind === "urine", hasStool: detail.hasStool || kind === "stool" };
      await this.db.careEvents.put(updatedEvent);
      await this.db.diaperDetails.put(updatedDetail);
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "UPDATE", "CARE_EVENT", { event: updatedEvent, detail: updatedDetail }, event.version));
    });
  }

  async startSleep(babyId: string, requestedStartedAt?: string) {
    if (requestedStartedAt) assertEventTimestamp(requestedStartedAt);
    const timestamp = await this.editTimestamp();
    const event: CareEvent = {
      id: createUuidV7(), scopeId: this.scopeId, babyId, eventType: "SLEEP",
      occurredAt: requestedStartedAt ?? timestamp, endedAt: null, note: null,
      ...this.actorFields(),
      version: 1, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
    };
    return this.db.transaction("rw", [this.db.babies, this.db.careEvents, this.db.localMutations], async () => {
      const baby = await this.db.babies.get(babyId);
      if (!baby || baby.scopeId !== this.scopeId || baby.archivedAt) throw new Error("Baby not found");
      const activeSleep = await this.db.careEvents.where("scopeId").equals(this.scopeId)
        .filter((item) => item.babyId === babyId && item.eventType === "SLEEP" && !item.endedAt && !item.deletedAt).first();
      if (activeSleep) return activeSleep.id;
      await this.db.careEvents.add(event);
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "CREATE", "CARE_EVENT", { event }, null));
      return event.id;
    });
  }

  async finishSleep(eventId: string, requestedEndedAt?: string) {
    if (requestedEndedAt) assertEventTimestamp(requestedEndedAt);
    const timestamp = requestedEndedAt ?? await this.editTimestamp();
    return this.db.transaction("rw", this.db.careEvents, this.db.localMutations, async () => {
      const event = await this.db.careEvents.get(eventId);
      if (!event || event.scopeId !== this.scopeId || event.eventType !== "SLEEP" || event.deletedAt) throw new Error("수면 기록을 찾지 못했어요");
      if (event.endedAt) return event.sleepKind ?? null;
      const endedAt = new Date(timestamp) < new Date(event.occurredAt) ? event.occurredAt : timestamp;
      const updatedEvent = { ...event, endedAt, updatedAt: timestamp, updatedBy: this.editedBy(event), version: event.version + 1 };
      await this.db.careEvents.put(updatedEvent);
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "UPDATE", "CARE_EVENT", { event: updatedEvent }, event.version));
      return event.sleepKind ?? null;
    });
  }

  async setSleepKind(eventId: string, sleepKind: SleepKind | null, restoreRevision = false) {
    if (sleepKind !== null && !isSleepKind(sleepKind)) throw new Error("Invalid sleep classification");
    const timestamp = await this.editTimestamp();
    await this.db.transaction("rw", this.db.careEvents, this.db.localMutations, async () => {
      const event = await this.db.careEvents.get(eventId);
      if (!event || event.scopeId !== this.scopeId || event.eventType !== "SLEEP" || event.deletedAt) throw new Error("수면 기록을 찾지 못했어요");
      if (!restoreRevision && (event.sleepKind ?? null) === sleepKind && hasValidSleepKind(event)) return;
      const edit = mutation(this.scopeId, event.id, "UPDATE", "CARE_EVENT", { sleepKindOnly: true }, event.version);
      // Keep the interval's edit clock independent from the category's clock.
      await this.db.careEvents.put({ ...event, sleepKind, sleepKindEditedAt: sleepKindEditTime(timestamp, event.sleepKindEditedAt), sleepKindEditId: edit.id, updatedBy: this.editedBy(event), version: event.version + 1 });
      await this.db.localMutations.add(edit);
    });
  }

  private async assertActiveBaby(babyId: string) {
    const baby = await this.db.babies.get(babyId);
    if (!baby || baby.scopeId !== this.scopeId || baby.archivedAt) throw new Error("Record not found");
  }

  async recordExtra(babyId: string, occurredAt: string, extra: ExtraRecord, presetId?: string, note: string | null = null) {
    const solidFood = extra.kind === "SOLID_FOOD";
    await requireExtraStorage(this.scopeId, solidFood);
    const { events, mutations, presets } = this.db.extraRecordStores(solidFood);
    assertEventTimestamp(occurredAt);
    if (!isExtraRecord(extra, extra.kind) || (solidFood && !isSolidFoodNote(note))) {
      throw new Error("EXTRA_RECORD_INVALID");
    }
    const timestamp = await this.editTimestamp();
    const event: CareEvent = {
      id: createUuidV7(), scopeId: this.scopeId, babyId, eventType: extra.kind, extra,
      occurredAt, endedAt: null, note: solidFood ? note : null, ...this.actorFields(),
      version: 1, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
    };
    await this.db.transaction("rw", [this.db.babies, presets, events, mutations], async () => {
      await this.assertActiveBaby(babyId);
      if (extra.kind !== "GROWTH") {
        const preset = presetId && await presets.get(presetId);
        if (!preset || preset.scopeId !== this.scopeId || preset.babyId !== babyId || preset.archivedAt || preset.name !== extra.name) {
          throw new Error("SUPPLEMENT_PRESET_CHANGED");
        }
      }
      await events.add(event);
      await mutations.add(mutation(this.scopeId, event.id, "CREATE", "CARE_EVENT", { event }, null));
    });
    return event.id;
  }

  async saveSupplementPreset(babyId: string, name: string, presetId?: string, archive = false, solidFood = false) {
    await requireExtraStorage(this.scopeId, solidFood);
    const { mutations, presets } = this.db.extraRecordStores(solidFood);
    const entityType = solidFood ? "SOLID_FOOD_PRESET" : "SUPPLEMENT_PRESET";
    const timestamp = await this.editTimestamp();
    const normalized = cleanSupplementName(name);
    return await this.db.transaction("rw", [this.db.babies, presets, mutations], async () => {
      await this.assertActiveBaby(babyId);
      const active = await presets.where("[scopeId+babyId]").equals([this.scopeId, babyId]).filter((row) => !row.archivedAt).toArray();
      const pending = presetId ? await mutations.where("entityId").equals(presetId)
        .filter((edit) => edit.scopeId === this.scopeId && edit.entityType === entityType).toArray() : [];
      const queued = latestExtraEdit(pending);
      const draft = blockedPresetDraft(queued);
      const existing = presetId ? await presets.get(presetId) : undefined;
      if (presetId && (!existing || existing.scopeId !== this.scopeId || existing.babyId !== babyId || (existing.archivedAt && !draft))) {
        throw new Error("SUPPLEMENT_PRESET_CHANGED");
      }
      if (!archive && !isSupplementName(normalized)) throw new Error("SUPPLEMENT_NAME_INVALID");
      if (!archive && active.some((row) => row.id !== presetId && row.name.toLowerCase() === normalized.toLowerCase())) {
        throw new Error(DUPLICATE_SUPPLEMENT_NAME);
      }
      // An archived server ID cannot be reopened. Keep the archive, or give a
      // repaired draft its own ID, with no change to historical intake names.
      if (existing?.archivedAt && draft) {
        await mutations.bulkDelete(pending.map(({ id }) => id));
        if (archive) return existing;
      }
      const previous = existing?.archivedAt ? undefined : existing;
      if (archive && !previous) throw new Error("SUPPLEMENT_PRESET_CHANGED");
      const baseVersion = previous ? Math.max(previous.version, (queued?.baseVersion ?? 0) + 1) : null;
      const next: SupplementPreset = {
        id: previous?.id ?? createUuidV7(), scopeId: this.scopeId, babyId, name: archive ? previous!.name : normalized,
        version: (baseVersion ?? 0) + 1, createdAt: previous?.createdAt ?? timestamp, updatedAt: previous ? nextExtraEditTime(timestamp, previous.updatedAt) : timestamp,
        archivedAt: archive ? timestamp : null,
      };
      await presets.put(next);
      await mutations.add(mutation(this.scopeId, next.id, archive ? "DELETE" : previous ? "UPDATE" : "CREATE", entityType, next, baseVersion));
      return next;
    });
  }

  private async updateExtraEvent(stored: CareEvent, change: (event: CareEvent, timestamp: string) => CareEvent, action: LocalMutation["operation"], presetId?: string) {
    const solidFood = stored.eventType === "SOLID_FOOD";
    await requireExtraStorage(this.scopeId, solidFood);
    const { events, mutations, presets } = this.db.extraRecordStores(solidFood);
    const timestamp = await this.editTimestamp();
    await this.db.transaction("rw", [this.db.babies, events, mutations, presets], async () => {
      const event = await events.get(stored.id);
      if (!event || event.scopeId !== this.scopeId) throw new Error("Record not found");
      const queued = latestExtraEdit(await mutations.where("entityId").equals(event.id).toArray());
      const draft = blockedExtraEventDraft(queued);
      const baseVersion = Math.max(event.version, (queued?.baseVersion ?? 0) + 1);
      const editedAt = nextExtraEditTime(timestamp, draft && draft.updatedAt > event.updatedAt ? draft.updatedAt : event.updatedAt);
      const next = { ...change(event, editedAt), updatedAt: editedAt, updatedBy: this.editedBy(event), version: baseVersion + 1 };
      if (action !== "DELETE") {
        await this.assertActiveBaby(next.babyId);
        if (!isExtraRecord(next.extra, next.eventType) || (solidFood && !isSolidFoodNote(next.note))) {
          throw new Error("EXTRA_RECORD_INVALID");
        }
        if (presetId && next.extra.kind !== "GROWTH") {
          const preset = await presets.get(presetId);
          if (!preset || preset.archivedAt || preset.scopeId !== this.scopeId || preset.babyId !== next.babyId || preset.name !== next.extra.name) {
            throw new Error("SUPPLEMENT_PRESET_CHANGED");
          }
        }
      }
      await events.put(next);
      await mutations.add(mutation(this.scopeId, event.id, action, "CARE_EVENT", { event: next }, baseVersion));
    });
  }

  async recordMeasurement(input: RecordMeasurementInput) {
    assertEventTimestamp(input.occurredAt);
    assertNote(input.note);
    if (!isMeasurementValueValid(input.kind, input.value)) throw new Error(measurementValueError(input.kind));
    const timestamp = await this.editTimestamp();
    const event: CareEvent = {
      id: createUuidV7(), scopeId: this.scopeId, babyId: input.babyId, eventType: "MEASUREMENT",
      occurredAt: input.occurredAt, endedAt: null, note: input.note?.trim() || null,
      ...this.actorFields(),
      version: 1, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
    };
    const detail: MeasurementDetail = {
      eventId: event.id, kind: input.kind, value: input.value,
      unit: input.kind === "WEIGHT" ? "G" : "CELSIUS",
      measuredAtFacility: input.measuredAtFacility ?? null,
    };
    await this.db.transaction("rw", this.db.careEvents, this.db.measurementDetails, this.db.localMutations, async () => {
      await this.db.careEvents.add(event);
      await this.db.measurementDetails.add(detail);
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "CREATE", "CARE_EVENT", { event, measurement: detail }, null));
    });
    return event.id;
  }

  async recordObservation(input: RecordObservationInput) {
    assertEventTimestamp(input.occurredAt);
    if (input.endedAt) assertEventTimestamp(input.endedAt);
    assertNote(input.note);
    const timestamp = await this.editTimestamp();
    if (input.endedAt && new Date(input.endedAt).getTime() <= new Date(input.occurredAt).getTime()) {
      throw new Error("Observation end time must be later than its start time");
    }
    const event: CareEvent = {
      id: createUuidV7(), scopeId: this.scopeId, babyId: input.babyId, eventType: "OBSERVATION",
      occurredAt: input.occurredAt, endedAt: input.endedAt ?? null, note: input.note?.trim() || null,
      ...this.actorFields(),
      version: 1, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
    };
    const item: HealthObservationItem = { id: createUuidV7(), eventId: event.id, code: input.code, value: input.value?.trim() || "PRESENT" };
    await this.db.transaction("rw", this.db.careEvents, this.db.healthObservationItems, this.db.localMutations, async () => {
      await this.db.careEvents.add(event);
      await this.db.healthObservationItems.add(item);
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "CREATE", "CARE_EVENT", { event, observations: [item] }, null));
    });
    return event.id;
  }

  async startBreastFeeding(babyId: string, side: "LEFT" | "RIGHT", requestedStartedAt?: string) {
    if (requestedStartedAt) assertEventTimestamp(requestedStartedAt);
    const state = await this.appState();
    if (state.activeTimers.some((timer) => timer.babyId === babyId)) throw new Error("A timer is already active for this baby");
    const timestamp = await this.editTimestamp();
    const startedAt = requestedStartedAt ?? timestamp;
    const event: CareEvent = {
      id: createUuidV7(), scopeId: this.scopeId, babyId, eventType: "FEEDING", occurredAt: startedAt,
      endedAt: null, note: null, ...this.actorFields(), version: 1, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
    };
    const detail = { eventId: event.id, method: "BREAST" as const, milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null };
    const segment: FeedingSegment = { id: createUuidV7(), eventId: event.id, side, startedAt, endedAt: null, sequence: 1 };
    const timer: ActiveTimer = { eventId: event.id, babyId, activeSide: side, paused: false };
    await this.db.transaction("rw", this.db.careEvents, this.db.feedingDetails, this.db.feedingSegments, this.db.appState, this.db.localMutations, async () => {
      await this.db.careEvents.add(event);
      await this.db.feedingDetails.add(detail);
      await this.db.feedingSegments.add(segment);
      await this.db.appState.put({ ...state, activeBabyId: babyId, activeTimers: [...state.activeTimers, timer], updatedAt: timestamp });
      await this.db.localMutations.add(mutation(this.scopeId, event.id, "CREATE", "CARE_EVENT", { event, detail, segments: [segment] }, null));
    });
    return event.id;
  }

  private async mutateActiveBreastTimer(
    eventId: string,
    requestedAt: string | undefined,
    options: { requireEvent?: boolean },
    apply: (context: { timer: ActiveTimer; at: string }) => Promise<{
      timer: ActiveTimer;
      mutationPayload: Record<string, unknown>;
    } | null>,
  ) {
    if (requestedAt) assertEventTimestamp(requestedAt);
    return this.enqueueFeedingTimerOperation(eventId, async () => {
      const at = requestedAt ?? await this.editTimestamp();
      await this.db.transaction("rw", this.db.careEvents, this.db.feedingSegments, this.db.appState, this.db.localMutations, async () => {
        const [event, state] = await Promise.all([this.db.careEvents.get(eventId), this.appState()]);
        if (!event) {
          if (options.requireEvent) throw new Error("Feeding timer not found");
          return;
        }
        const timer = state.activeTimers.find((item) => item.eventId === eventId);
        if (!timer) return;
        const result = await apply({ timer, at });
        if (!result) return;
        const updatedEvent = { ...event, version: event.version + 1, updatedAt: at, updatedBy: this.editedBy(event) };
        await this.db.careEvents.put(updatedEvent);
        await this.db.appState.put({ ...state, activeTimers: state.activeTimers.map((item) => item.eventId === eventId ? result.timer : item), updatedAt: at });
        await this.db.localMutations.add(mutation(this.scopeId, eventId, "UPDATE", "CARE_EVENT", result.mutationPayload, event.version));
      });
    });
  }

  async switchBreastSide(eventId: string, side: "LEFT" | "RIGHT", requestedAt?: string) {
    return this.mutateActiveBreastTimer(eventId, requestedAt, { requireEvent: true }, async ({ timer, at }) => {
      if (timer.activeSide === side) return null;
      const segments = await this.db.feedingSegments.where("eventId").equals(eventId).toArray();
      const open = segments.find((segment) => !segment.endedAt);
      if (open) await this.db.feedingSegments.put({ ...open, endedAt: at });
      await this.db.feedingSegments.add({ id: createUuidV7(), eventId, side, startedAt: at, endedAt: null, sequence: await nextSequence(this.db.feedingSegments, eventId) });
      return { timer: { ...timer, activeSide: side, paused: false }, mutationPayload: { activeSide: side, paused: false } };
    });
  }

  async pauseBreastFeeding(eventId: string, requestedAt?: string) {
    return this.mutateActiveBreastTimer(eventId, requestedAt, {}, async ({ timer, at }) => {
      if (timer.paused) return null;
      const segments = await this.db.feedingSegments.where("eventId").equals(eventId).toArray();
      const open = segments.find((segment) => !segment.endedAt);
      if (open) await this.db.feedingSegments.put({ ...open, endedAt: at });
      return { timer: { ...timer, paused: true }, mutationPayload: { paused: true } };
    });
  }

  async resumeBreastFeeding(eventId: string, requestedAt?: string) {
    return this.mutateActiveBreastTimer(eventId, requestedAt, {}, async ({ timer, at }) => {
      if (!timer.paused) return null;
      await this.db.feedingSegments.add({ id: createUuidV7(), eventId, side: timer.activeSide, startedAt: at, endedAt: null, sequence: await nextSequence(this.db.feedingSegments, eventId) });
      return { timer: { ...timer, paused: false }, mutationPayload: { paused: false } };
    });
  }

  async finishBreastFeeding(eventId: string, requestedEndedAt?: string) {
    if (requestedEndedAt) assertEventTimestamp(requestedEndedAt);
    return this.enqueueFeedingTimerOperation(eventId, async () => {
      const at = requestedEndedAt ?? await this.editTimestamp();
      await this.db.transaction("rw", this.db.careEvents, this.db.feedingSegments, this.db.appState, this.db.localMutations, async () => {
        const [event, state] = await Promise.all([this.db.careEvents.get(eventId), this.appState()]);
        if (!event) throw new Error("Feeding timer not found");
        if (event.endedAt || !state.activeTimers.some((timer) => timer.eventId === eventId)) return;
        const segments = await this.db.feedingSegments.where("eventId").equals(eventId).toArray();
        const limitAt = breastFeedingLimitReachedAt(segments, Date.parse(at));
        const endedAt = limitAt ?? at;
        for (const segment of segments) {
          if (limitAt && Date.parse(segment.startedAt) >= Date.parse(limitAt)) {
            await this.db.feedingSegments.delete(segment.id);
          } else if (!segment.endedAt || Date.parse(segment.endedAt) > Date.parse(endedAt)) {
            await this.db.feedingSegments.put({ ...segment, endedAt });
          }
        }
        const updatedEvent = { ...event, endedAt, version: event.version + 1, updatedAt: at, updatedBy: this.editedBy(event) };
        await this.db.careEvents.put(updatedEvent);
        await this.db.appState.put({ ...state, activeTimers: state.activeTimers.filter((item) => item.eventId !== eventId), updatedAt: at });
        await this.db.localMutations.add(mutation(this.scopeId, eventId, "UPDATE", "CARE_EVENT", { endedAt }, event.version));
      });
    });
  }

  private async rebuildBreastSegments(
    eventId: string,
    occurredAt: string,
    segments: NonNullable<UpdateEventInput["breast"]>["segments"],
  ) {
    const requestedSegments = segments
      .map((segment) => ({ ...segment, durationSeconds: Math.round(segment.durationSeconds) }))
      .filter((segment) => Number.isFinite(segment.durationSeconds) && segment.durationSeconds > 0);
    if (requestedSegments.length === 0) throw new Error("A breast feeding record needs at least one timed segment");
    const existingSegments = await this.db.feedingSegments.where("eventId").equals(eventId).sortBy("sequence");
    const preservedGaps = existingSegments.map((segment, index) => {
      if (index === 0) return 0;
      const previousEnd = existingSegments[index - 1].endedAt;
      return previousEnd ? Math.max(0, new Date(segment.startedAt).getTime() - new Date(previousEnd).getTime()) : 0;
    });
    let cursor = new Date(occurredAt).getTime();
    const rebuiltBreastSegments: FeedingSegment[] = requestedSegments.map((segment, index) => {
      cursor += preservedGaps[index] ?? 0;
      const startedAt = new Date(cursor).toISOString();
      cursor += segment.durationSeconds * 1000;
      return {
        id: existingSegments[index]?.id ?? createUuidV7(),
        eventId,
        side: segment.side,
        startedAt,
        endedAt: new Date(cursor).toISOString(),
        sequence: index + 1,
      };
    });
    const retainedIds = new Set(rebuiltBreastSegments.map((segment) => segment.id));
    const removedIds = existingSegments.filter((segment) => !retainedIds.has(segment.id)).map((segment) => segment.id);
    if (removedIds.length > 0) await this.db.feedingSegments.bulkDelete(removedIds);
    await this.db.feedingSegments.bulkPut(rebuiltBreastSegments);
    return { rebuiltBreastSegments, endedAt: new Date(cursor).toISOString() };
  }

  async updateEvent(input: UpdateEventInput) {
    assertEventTimestamp(input.occurredAt);
    const extra = await this.db.extraCareEvents.get(input.eventId) ?? await this.db.solidFoodEvents.get(input.eventId);
    if (extra) {
      return this.updateExtraEvent(extra, (event) => {
        if (event.deletedAt && !input.restoreDeleted) throw new Error("Record not found");
        return { ...event, occurredAt: input.occurredAt, extra: input.extra ?? event.extra,
          note: event.eventType === "SOLID_FOOD" ? input.note : event.note, deletedAt: null };
      }, input.restoreDeleted ? "RESTORE" : "UPDATE", input.extraPresetId);
    }
    if (input.extra && isExtraEventType(input.extra.kind)) throw new Error("Record not found");
    if (input.endedAt) assertEventTimestamp(input.endedAt);
    if (input.bottle) {
      assertBottleAmounts(input.bottle);
      assertBottleDuration(input.bottle);
    }
    assertNote(input.note);
    if (input.measurement && !isMeasurementValueValid(input.measurement.kind, input.measurement.value)) {
      throw new Error(measurementValueError(input.measurement.kind));
    }
    const timestamp = await this.editTimestamp();
    await this.db.transaction("rw", [this.db.careEvents, this.db.feedingDetails, this.db.feedingSegments, this.db.diaperDetails, this.db.measurementDetails, this.db.healthObservationItems, this.db.appState, this.db.localMutations], async () => {
      const event = await this.db.careEvents.get(input.eventId);
      if (!event || event.scopeId !== this.scopeId || (event.deletedAt && !input.restoreDeleted)) throw new Error("Record not found");
      if (event.eventType === "SLEEP" && event.endedAt && input.endedAt === null) {
        throw new Error("Completed sleep requires an end time");
      }
      if (input.sleepKind !== undefined && (event.eventType !== "SLEEP" || (input.sleepKind !== null && !isSleepKind(input.sleepKind)))) {
        throw new Error("Invalid sleep classification");
      }
      const state = await this.appState();
      const activeTimer = state.activeTimers.find((timer) => timer.eventId === event.id);
      if (activeTimer && input.babyId !== event.babyId && state.activeTimers.some((timer) => timer.eventId !== event.id && timer.babyId === input.babyId)) {
        throw new Error("The destination baby already has an active timer");
      }
      const feedingDetail = event.eventType === "FEEDING" ? await this.db.feedingDetails.get(event.id) : null;
      const occurredDelta = new Date(input.occurredAt).getTime() - new Date(event.occurredAt).getTime();
      let shiftedEndedAt = event.endedAt;
      if (input.endedAt !== undefined) {
        if (input.endedAt && new Date(input.endedAt).getTime() < new Date(input.occurredAt).getTime()) throw new Error("End time cannot be earlier than start time");
        shiftedEndedAt = input.endedAt;
      }
      let rebuiltBreastSegments: FeedingSegment[] | undefined;
      if (feedingDetail?.method === "BREAST" && input.breast) {
        if (activeTimer) throw new Error("Finish the active timer before editing feeding segments");
        const rebuilt = await this.rebuildBreastSegments(event.id, input.occurredAt, input.breast.segments);
        rebuiltBreastSegments = rebuilt.rebuiltBreastSegments;
        shiftedEndedAt = rebuilt.endedAt;
      } else if (feedingDetail?.method === "BREAST" && occurredDelta !== 0) {
        const segments = await this.db.feedingSegments.where("eventId").equals(event.id).toArray();
        await this.db.feedingSegments.bulkPut(segments.map((segment) => ({
          ...segment,
          startedAt: new Date(new Date(segment.startedAt).getTime() + occurredDelta).toISOString(),
          endedAt: segment.endedAt ? new Date(new Date(segment.endedAt).getTime() + occurredDelta).toISOString() : null,
        })));
        shiftedEndedAt = event.endedAt ? new Date(new Date(event.endedAt).getTime() + occurredDelta).toISOString() : null;
      }
      if (event.eventType === "SLEEP" && shiftedEndedAt && Date.parse(shiftedEndedAt) < Date.parse(input.occurredAt)) {
        throw new Error("End time cannot be earlier than start time");
      }
      const updatedEvent: CareEvent = { ...event, babyId: input.babyId, occurredAt: input.occurredAt, endedAt: shiftedEndedAt, note: input.note, version: event.version + 1, updatedAt: timestamp, updatedBy: this.editedBy(event), deletedAt: input.restoreDeleted ? null : event.deletedAt };
      const edit = mutation(this.scopeId, event.id, input.restoreDeleted && event.deletedAt ? "RESTORE" : "UPDATE", "CARE_EVENT", null, event.version);
      const sleepKindChanged = input.sleepKind !== undefined && (input.restoreDeleted || (event.sleepKind ?? null) !== input.sleepKind || !hasValidSleepKind(event));
      if (sleepKindChanged) {
        updatedEvent.sleepKind = input.sleepKind;
        updatedEvent.sleepKindEditedAt = sleepKindEditTime(timestamp, event.sleepKindEditedAt);
        updatedEvent.sleepKindEditId = edit.id;
      }
      await this.db.careEvents.put(updatedEvent);
      if (activeTimer && activeTimer.babyId !== input.babyId) {
        await this.db.appState.put({ ...state, activeTimers: state.activeTimers.map((timer) => timer.eventId === event.id ? { ...timer, babyId: input.babyId } : timer), updatedAt: timestamp });
      }
      if (input.bottle) {
        await this.db.feedingDetails.put({
          eventId: event.id,
          method: "BOTTLE",
          milkType: input.bottle.milkType ?? "FORMULA",
          offeredMl: input.bottle.offeredMl ?? null,
          consumedMl: input.bottle.amountKnown ? input.bottle.consumedMl : null,
          amountKnown: input.bottle.amountKnown,
          durationSeconds: input.bottle.durationSeconds ?? null,
        });
      }
      if (input.diaper) {
        if (!input.diaper.hasUrine && !input.diaper.hasStool) throw new Error("A diaper record needs urine or stool");
        await this.db.diaperDetails.put({
          eventId: event.id,
          hasUrine: input.diaper.hasUrine,
          hasStool: input.diaper.hasStool,
          urineAmount: input.diaper.hasUrine ? input.diaper.urineAmount ?? null : null,
          stoolAmount: input.diaper.hasStool ? input.diaper.stoolAmount ?? null : null,
          stoolColor: input.diaper.hasStool ? input.diaper.stoolColor ?? null : null,
          stoolConsistency: input.diaper.hasStool ? input.diaper.stoolConsistency ?? null : null,
        });
      }
      if (input.measurement) {
        await this.db.measurementDetails.put({ eventId: event.id, kind: input.measurement.kind, value: input.measurement.value, unit: input.measurement.kind === "WEIGHT" ? "G" : "CELSIUS", measuredAtFacility: input.measurement.measuredAtFacility ?? null });
      }
      if (input.observation) {
        await this.db.healthObservationItems.where("eventId").equals(event.id).delete();
        await this.db.healthObservationItems.add({ id: createUuidV7(), eventId: event.id, code: input.observation.code, value: input.observation.value || "PRESENT" });
      }
      await this.db.localMutations.add({ ...edit, payload: { event: updatedEvent, breastSegments: rebuiltBreastSegments, bottle: input.bottle, diaper: input.diaper, measurement: input.measurement, observation: input.observation } });
    });
  }

  async deleteEvent(eventId: string) {
    await this.changeDeletion(eventId, "DELETE");
  }

  async restoreEvent(eventId: string) {
    await this.changeDeletion(eventId, "RESTORE");
  }

  private async changeDeletion(eventId: string, operation: "DELETE" | "RESTORE") {
    const extra = await this.db.extraCareEvents.get(eventId) ?? await this.db.solidFoodEvents.get(eventId);
    if (extra) {
      return this.updateExtraEvent(extra, (event, timestamp) => ({ ...event, deletedAt: operation === "DELETE" ? timestamp : null }), operation);
    }
    const timestamp = await this.editTimestamp();
    await this.db.transaction("rw", this.db.careEvents, this.db.appState, this.db.localMutations, async () => {
      const [event, state] = await Promise.all([this.db.careEvents.get(eventId), this.appState()]);
      if (!event || event.scopeId !== this.scopeId) throw new Error("Record not found");
      const updatedEvent = { ...event, deletedAt: operation === "DELETE" ? timestamp : null, version: event.version + 1, updatedAt: timestamp, updatedBy: this.editedBy(event) };
      await this.db.careEvents.put(updatedEvent);
      if (operation === "DELETE") {
        await this.db.appState.put({ ...state, activeTimers: state.activeTimers.filter((timer) => timer.eventId !== eventId), updatedAt: timestamp });
      }
      await this.db.localMutations.add(mutation(this.scopeId, event.id, operation, "CARE_EVENT", { deletedAt: updatedEvent.deletedAt }, event.version));
    });
  }
}
