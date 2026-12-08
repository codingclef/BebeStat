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

export function useTimelineData(scopeId: string, babyId: string | null, from: number, eventType: CareEvent["eventType"] | null) {
  const queryKey = `${scopeId}:${babyId ?? "none"}:${from}:${eventType ?? "all"}`;
  const [result, setResult] = useState<{ key: string; snapshot: TimelineSnapshot }>({ key: queryKey, snapshot: emptyTimeline });

  useEffect(() => {
    if (!babyId) return;
    let cancelled = false;
    let subscription: { unsubscribe: () => void } | undefined;
    void getBebeStatDatabase().then((db) => {
      if (cancelled) return;
      const repository = new CareRepository(db, scopeId);
      subscription = liveQuery(() => repository.timelineSnapshot(babyId, from, eventType)).subscribe({
        next: (snapshot) => setResult({ key: queryKey, snapshot }),
        error: () => setResult({ key: queryKey, snapshot: emptyTimeline }),
      });
    }).catch(() => {
      if (!cancelled) setResult({ key: queryKey, snapshot: emptyTimeline });
    });
    return () => { cancelled = true; subscription?.unsubscribe(); };
  }, [babyId, eventType, from, queryKey, scopeId]);

  return result.key === queryKey ? result.snapshot : emptyTimeline;
}
