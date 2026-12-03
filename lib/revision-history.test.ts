import { describe, expect, it } from "vitest";
import { revisionToUpdateEventInput } from "./revision-history";

describe("revision history recovery", () => {
  it("converts a server breast snapshot into one explicit local edit", () => {
    const recovered = revisionToUpdateEventInput({
      event: { id: "event-1", baby_id: "baby-1", event_type: "FEEDING", occurred_at: "2026-08-28T00:00:00.000Z", note: "old" },
      feeding: { method: "BREAST", amount_known: false },
      segments: [
        { side: "LEFT", started_at: "2026-08-28T00:00:00.000Z", ended_at: "2026-08-28T00:05:30.000Z" },
        { side: "RIGHT", started_at: "2026-08-28T00:07:00.000Z", ended_at: "2026-08-28T00:10:00.000Z" },
      ],
    });
    expect(recovered).toEqual({
      kind: "BREAST",
      input: {
        eventId: "event-1", babyId: "baby-1", occurredAt: "2026-08-28T00:00:00.000Z", note: "old", restoreDeleted: true,
        breast: { segments: [{ side: "LEFT", durationSeconds: 330 }, { side: "RIGHT", durationSeconds: 180 }] },
      },
    });
  });

  it("accepts stale client payloads and keeps 0ml distinct from unknown", () => {
    const recovered = revisionToUpdateEventInput({
      event: { id: "event-2", babyId: "baby-1", eventType: "FEEDING", occurredAt: "2026-08-28T01:00:00.000Z", note: null },
      feeding: { method: "BOTTLE", amountKnown: true, consumedMl: 0, offeredMl: 40, milkType: "FORMULA", durationSeconds: 480 },
      segments: [],
    });
    expect(recovered?.kind).toBe("BOTTLE");
    expect(recovered?.input.bottle).toMatchObject({ amountKnown: true, consumedMl: 0, offeredMl: 40, durationSeconds: 480 });
  });

  it("rejects incomplete or still-running historical timers", () => {
    expect(revisionToUpdateEventInput({ event: { id: "event-1" } })).toBeNull();
    expect(revisionToUpdateEventInput({
      event: { id: "event-1", babyId: "baby-1", eventType: "FEEDING", occurredAt: "2026-08-28T00:00:00.000Z" },
      feeding: { method: "BREAST" },
      segments: [{ side: "LEFT", startedAt: "2026-08-28T00:00:00.000Z", endedAt: null }],
    })).toBeNull();
  });

  it("recovers completed sleep, measurement, and observation snapshots", () => {
    expect(revisionToUpdateEventInput({ event: { id: "sleep", baby_id: "baby-1", event_type: "SLEEP", occurred_at: "2026-08-28T00:00:00.000Z", ended_at: "2026-08-28T01:00:00.000Z" } })).toMatchObject({ kind: "SLEEP", input: { endedAt: "2026-08-28T01:00:00.000Z" } });
    expect(revisionToUpdateEventInput({ event: { id: "weight", baby_id: "baby-1", event_type: "MEASUREMENT", occurred_at: "2026-08-28T00:00:00.000Z" }, measurement: { kind: "WEIGHT", value: 3320, measured_at_facility: true } })).toMatchObject({ kind: "MEASUREMENT", input: { measurement: { kind: "WEIGHT", value: 3320, measuredAtFacility: true } } });
    expect(revisionToUpdateEventInput({ event: { id: "observation", baby_id: "baby-1", event_type: "OBSERVATION", occurred_at: "2026-08-28T00:00:00.000Z" }, observations: [{ code: "RASH", value: "PRESENT" }] })).toMatchObject({ kind: "OBSERVATION", input: { observation: { code: "RASH", value: "PRESENT" } } });
  });

  it("distinguishes an omitted historical sleep category from an explicit clear", () => {
    const event = { id: "sleep", baby_id: "baby-1", event_type: "SLEEP", occurred_at: "2026-08-28T00:00:00.000Z", ended_at: "2026-08-28T01:00:00.000Z" };
    expect(revisionToUpdateEventInput({ event })?.input).not.toHaveProperty("sleepKind");
    expect(revisionToUpdateEventInput({ event: { ...event, sleep_kind: null, sleep_kind_edit_id: null } })?.input).not.toHaveProperty("sleepKind");
    expect(revisionToUpdateEventInput({ event: { ...event, sleep_kind: null, sleep_kind_edit_id: crypto.randomUUID() } })?.input).toHaveProperty("sleepKind", null);
    expect(revisionToUpdateEventInput({ event: { ...event, sleepKind: "NIGHT" } })?.input).toHaveProperty("sleepKind", "NIGHT");
  });

  it("can restore classification alone from a revision captured while the interval was open", () => {
    const event = { id: "sleep", baby_id: "baby-1", event_type: "SLEEP", occurred_at: "2026-08-28T00:00:00.000Z", ended_at: null, sleep_kind: null };
    const revision = revisionToUpdateEventInput({ event, sleepKindOnly: true });
    expect(revision).toMatchObject({ kind: "SLEEP_KIND", input: { eventId: "sleep", sleepKind: null } });
    expect(revision?.input).not.toHaveProperty("endedAt");
    expect(revision?.input).not.toHaveProperty("restoreDeleted");
  });
});
