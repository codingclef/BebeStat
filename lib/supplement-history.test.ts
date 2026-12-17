import { describe, expect, it } from "vitest";
import type { CareEvent } from "./domain";
import { lastSupplementRecordedToday } from "./supplement-history";
import { formatClock } from "./time";

const baby = { id: "current-child", scopeId: "current-family" };
const name = "비타민 D";
const today = (time: string) => `2026-12-17T${time}:00+09:00`;
const yesterday = "2026-12-16T23:59:00+09:00";
const now = Date.parse(today("09:40"));

function supplement(id: string, occurredAt: string, overrides: Partial<CareEvent> = {}): CareEvent {
  return {
    id, scopeId: baby.scopeId, babyId: baby.id, occurredAt, eventType: "SUPPLEMENT", extra: { kind: "SUPPLEMENT", name },
    version: 1, endedAt: null, note: null, createdAt: occurredAt, updatedAt: occurredAt, deletedAt: null, ...overrides,
  };
}

describe("the last saved supplement entry on the app's day", () => {
  it("uses the newest occurred time for the exact child, family, stored name and record type", () => {
    const newest = "2026-12-17T00:30:00Z";
    const rows = [
      supplement("other-child", today("09:39"), { babyId: "other-child" }),
      supplement("other-family", today("09:38"), { scopeId: "other-family" }),
      supplement("renamed", today("09:37"), { extra: { kind: "SUPPLEMENT", name: "비타민 d" } }),
      supplement("food", today("09:36"), { eventType: "SOLID_FOOD", extra: { kind: "SOLID_FOOD", name } }),
      supplement("blocked-draft", today("09:35")),
      supplement("latest", newest),
      supplement("older", today("09:26")),
      supplement("deleted", today("09:33"), { deletedAt: today("09:34") }),
      supplement("future", today("09:41")),
      supplement("invalid", "invalid"),
    ];
    const result = lastSupplementRecordedToday({ now, events: rows, blockedIds: ["blocked-draft"] }, baby, name);
    expect(result).toBe(newest);
    expect(formatClock(result!, "ko")).toBe("09:30");
  });

  it("loses yesterday exactly at Tokyo midnight and accepts an entry on the boundary", () => {
    const midnight = today("00:00");
    const events = [supplement("yesterday", yesterday), supplement("today", midnight)];
    expect(lastSupplementRecordedToday({ events, now: Date.parse(midnight) - 1 }, baby, name)).toBe(yesterday);
    expect(lastSupplementRecordedToday({ events: events.slice(0, 1), now: Date.parse(midnight) }, baby, name)).toBeNull();
    expect(lastSupplementRecordedToday({ events, now: Date.parse(midnight) }, baby, name)).toBe(midnight);
  });

  it("tracks the latest snapshot's edits, deletions and no matching record without inventing a label", () => {
    const earlier = supplement("earlier", today("08:00"));
    const latest = supplement("latest", today("09:30"));
    expect(lastSupplementRecordedToday({ now, events: [earlier, latest] }, baby, name)).toBe(latest.occurredAt);
    expect(lastSupplementRecordedToday({ now, events: [earlier, { ...latest, occurredAt: yesterday }] }, baby, name)).toBe(earlier.occurredAt);
    expect(lastSupplementRecordedToday({ now, events: [{ ...earlier, deletedAt: today("09:37") }] }, baby, name)).toBeNull();
  });
});
