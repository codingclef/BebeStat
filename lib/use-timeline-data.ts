"use client";

import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import { CareRepository, type TimelineSnapshot } from "./care-repository";
import type { CareEvent } from "./domain";
import { getHaruwaDatabase } from "./local-db";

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
    const repository = new CareRepository(getHaruwaDatabase(), scopeId);
    const subscription = liveQuery(() => repository.timelineSnapshot(babyId, from, eventType)).subscribe({
      next: (snapshot) => setResult({ key: queryKey, snapshot }),
      error: () => setResult({ key: queryKey, snapshot: emptyTimeline }),
    });
    return () => subscription.unsubscribe();
  }, [babyId, eventType, from, queryKey, scopeId]);

  return result.key === queryKey ? result.snapshot : emptyTimeline;
}
