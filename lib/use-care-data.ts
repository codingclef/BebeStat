"use client";

import { liveQuery } from "dexie";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CareRepository } from "./care-repository";
import type { CareSnapshot, CreateBabyInput, RecordBottleInput, RecordDiaperInput, RecordMeasurementInput, RecordObservationInput, UpdateBabyInput, UpdateEventInput } from "./domain";
import { LOCAL_SCOPE_ID } from "./domain";
import { getBebeStatDatabase } from "./device-database";
import { requestPersistentStorage } from "./storage-persistence";

const emptySnapshot: CareSnapshot = {
  babies: [],
  activeBabyId: null,
  activeTimers: [],
  events: [],
  feedingDetails: [],
  feedingSegments: [],
  diaperDetails: [],
  measurementDetails: [],
  healthObservationItems: [],
  syncState: null,
  pendingCount: 0,
  blockedCount: 0,
  conflictCount: 0,
};

export function useCareData(scopeId = LOCAL_SCOPE_ID, afterWrite?: () => void, actorId: string | null = null) {
  const repositoryRef = useRef<CareRepository | null>(null);
  const [snapshot, setSnapshot] = useState<CareSnapshot>(emptySnapshot);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let subscription: { unsubscribe: () => void } | null = null;
    void getBebeStatDatabase().then(async (db) => {
      const repository = new CareRepository(db, scopeId, actorId);
      await repository.initialize();
      if (cancelled) return;
      repositoryRef.current = repository;
      void requestPersistentStorage();
      subscription = liveQuery(() => repository.snapshot()).subscribe({
        next: (nextSnapshot) => {
          setSnapshot(nextSnapshot);
          setReady(true);
          setError(null);
        },
        error: (cause) => {
          setError(cause instanceof Error ? cause.message : "로컬 기록을 불러오지 못했어요");
          setReady(true);
        },
      });
    }).catch((cause) => {
      if (!cancelled) {
        setError(cause instanceof Error ? cause.message : "로컬 기록을 불러오지 못했어요");
        setReady(true);
      }
    });
    return () => {
      cancelled = true;
      subscription?.unsubscribe();
      repositoryRef.current = null;
    };
  }, [actorId, scopeId]);

  const run = useCallback(async <T,>(action: (repository: CareRepository) => Promise<T>, reportError = true, triggerSync = true) => {
    const repository = repositoryRef.current;
    if (!repository) throw new Error("로컬 저장소를 준비하고 있어요");
    try {
      if (reportError) setError(null);
      const result = await action(repository);
      if (triggerSync) afterWrite?.();
      return result;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "기록을 저장하지 못했어요";
      if (reportError) setError(message);
      throw cause;
    }
  }, [afterWrite]);

  const actions = useMemo(() => ({
    clearError: () => setError(null),
    createBaby: (input: CreateBabyInput) => run((repository) => repository.createBaby(input)),
    updateBaby: (input: UpdateBabyInput) => run((repository) => repository.updateBaby(input)),
    setActiveBaby: (babyId: string) => run((repository) => repository.setActiveBaby(babyId), true, false),
    saveFeedingIntervals: (...args: Parameters<CareRepository["saveFeedingIntervals"]>) => run((repository) => repository.saveFeedingIntervals(...args), false),
    archiveBaby: (babyId: string) => run((repository) => repository.archiveBaby(babyId)),
    recordBottle: (input: RecordBottleInput) => run((repository) => repository.recordBottle(input)),
    recordDiaper: (input: RecordDiaperInput) => run((repository) => repository.recordDiaper(input)),
    startSleep: (babyId: string, startedAt?: string) => run((repository) => repository.startSleep(babyId, startedAt)),
    finishSleep: (eventId: string, endedAt?: string) => run((repository) => repository.finishSleep(eventId, endedAt)),
    setSleepKind: (...args: Parameters<CareRepository["setSleepKind"]>) => run((repository) => repository.setSleepKind(...args)),
    recordExtra: (...args: Parameters<CareRepository["recordExtra"]>) => run((repository) => repository.recordExtra(...args)),
    saveSupplementPreset: (...args: Parameters<CareRepository["saveSupplementPreset"]>) => run((repository) => repository.saveSupplementPreset(...args)),
    recordMeasurement: (input: RecordMeasurementInput) => run((repository) => repository.recordMeasurement(input)),
    recordObservation: (input: RecordObservationInput) => run((repository) => repository.recordObservation(input)),
    addToDiaper: (eventId: string, kind: "urine" | "stool") => run((repository) => repository.addToDiaper(eventId, kind)),
    startBreastFeeding: (babyId: string, side: "LEFT" | "RIGHT", startedAt?: string) => run((repository) => repository.startBreastFeeding(babyId, side, startedAt)),
    switchBreastSide: (eventId: string, side: "LEFT" | "RIGHT") => run((repository) => repository.switchBreastSide(eventId, side)),
    pauseBreastFeeding: (eventId: string) => run((repository) => repository.pauseBreastFeeding(eventId)),
    resumeBreastFeeding: (eventId: string) => run((repository) => repository.resumeBreastFeeding(eventId)),
    finishBreastFeeding: (eventId: string) => run((repository) => repository.finishBreastFeeding(eventId)),
    updateEvent: (input: UpdateEventInput) => run((repository) => repository.updateEvent(input)),
    deleteEvent: (eventId: string) => run((repository) => repository.deleteEvent(eventId)),
    restoreEvent: (eventId: string) => run((repository) => repository.restoreEvent(eventId)),
  }), [run]);

  return useMemo(() => ({ snapshot, ready, error, ...actions }), [actions, error, ready, snapshot]);
}
