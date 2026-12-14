import { expect, test } from "vitest";
import { timelineNapNumbers } from "./sleep-kind";

function nap(id: string, start: number, end: number) {
  return { id, eventType: "SLEEP" as const, occurredAt: new Date(start).toISOString(), endedAt: new Date(end).toISOString() };
}

test("numbers overlapping naps together, keeping touching and zero-length records separate", () => {
  const numbers = timelineNapNumbers([
    nap("next", 60, 70), nap("extension", 45, 60), nap("point", 30, 30),
    nap("nested", 20, 25), nap("first", 10, 50),
  ]);
  expect(Object.fromEntries(numbers)).toEqual({ first: 1, nested: 1, point: 2, extension: 1, next: 3 });
});

test("recalculates after reclassification and ignores ongoing sleep and other events", () => {
  const early = nap("early", 10, 20);
  const events = [{ ...nap("ongoing", 50, 60), endedAt: null }, nap("late", 30, 40),
    { ...nap("other", 21, 25), eventType: "FEEDING" as const }];
  expect(timelineNapNumbers([...events, early]).get("late")).toBe(2);
  expect(Object.fromEntries(timelineNapNumbers([...events, { ...early, sleepKind: "NIGHT" }]))).toEqual({ late: 1 });
});
