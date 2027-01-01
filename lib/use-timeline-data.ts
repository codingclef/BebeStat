"use client";

import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import { CareRepository, type TimelineSnapshot } from "./care-repository";
import type { CareEvent } from "./domain";
import { getBebeStatDatabase } from "./device-database";

const emptyTimeline: TimelineSnapshot = {
  events: [],
  feedingDetails: [],
  feedingSegments: [],
  diaperDetails: [],
  measurementDetails: [],
  healthObservationItems: [],
  hasOlder: false,
};

export function useTimelineData(scopeId: string, babyId: string | null, from: number, eventType: CareEvent["eventType"] | null, mode: "timeline" | "week" | "boundary" = "timeline") {
  const queryKey = `${mode}:${scopeId}:${babyId ?? "none"}:${from}:${eventType ?? "all"}`;
  const [result, setResult] = useState<{ key: string; snapshot: TimelineSnapshot; failed?: boolean } | null>(null);

  useEffect(() => {
    if (!babyId) return;
    let cancelled = false;
    let subscription: { unsubscribe: () => void } | undefined;
    void getBebeStatDatabase().then((db) => {
      if (cancelled) return;
      const repository = new CareRepository(db, scopeId);
      subscription = liveQuery(() => mode === "timeline"
        ? repository.timelineSnapshot(babyId, from, eventType)
        : repository.weeklySnapshot(babyId, from, mode === "week")).subscribe({
        next: (snapshot) => { if (!cancelled) setResult({ key: queryKey, snapshot }); },
        error: () => { if (!cancelled) setResult({ key: queryKey, snapshot: emptyTimeline, failed: true }); },
      });
    }).catch(() => {
      if (!cancelled) setResult({ key: queryKey, snapshot: emptyTimeline, failed: true });
    });
    return () => { cancelled = true; subscription?.unsubscribe(); };
  }, [babyId, eventType, from, mode, queryKey, scopeId]);

  return result?.key === queryKey
    ? { snapshot: result.snapshot, pending: false, failed: Boolean(result.failed) }
    : { snapshot: emptyTimeline, pending: true, failed: false };
}
