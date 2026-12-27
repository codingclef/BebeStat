import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeFamilyChildPhotoCache } from "./child-photo-cache";
import type { Baby } from "./domain";
import { BebeStatDatabase } from "./local-db";
import {
  createFamilyPhotoController,
  LEASE_MS,
  MAX_BACKOFF_MS,
  REFRESH_MS,
  type PhotoState,
  type PhotoValue,
} from "./use-child-photo";

const FAMILY = "11111111-1111-4111-8111-111111111111";
const ACTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BABY_ID = "33333333-3333-4333-8333-333333333333";

const baby: Baby = {
  id: BABY_ID,
  scopeId: FAMILY,
  displayName: "Fixture",
  birthDate: "2026-01-01",
  birthTime: null,
  birthTimezone: "Asia/Tokyo",
  version: 1,
  createdAt: "2026-01-01T09:00:00.000Z",
  updatedAt: "2026-01-01T09:00:00.000Z",
  archivedAt: null,
};

function jpeg(text: string) {
  return new Blob([text.padEnd(8, "-")], { type: "image/jpeg" });
}

type ScheduledTimer = { id: number; dueAt: number; fn: () => void };

describe("family photo controller cache hydration and loop safety", () => {
  let db: BebeStatDatabase;
  let nowMs: number;
  let online: boolean;
  let hidden: boolean;
  let urlSeq: number;
  let timerSeq: number;
  let timers: Map<number, ScheduledTimer>;
  let revokedUrls: string[];
  let states: (PhotoState | null)[];

  beforeEach(async () => {
    nowMs = 10_000;
    online = true;
    hidden = false;
    urlSeq = 0;
    timerSeq = 0;
    timers = new Map();
    revokedUrls = [];
    states = [];
    db = new BebeStatDatabase(`use-child-photo-${crypto.randomUUID()}`);
    await db.open();
    await db.babies.add(baby);
  });

  afterEach(async () => {
    timers.clear();
    db.close();
    await db.delete();
  });

  function makeController(
    request: (change: Blob | null | undefined, signal: AbortSignal, revision?: string) => Promise<PhotoValue | null>,
  ) {
    return createFamilyPhotoController({
      key: JSON.stringify([FAMILY, ACTOR, BABY_ID]),
      family: FAMILY,
      actor: ACTOR,
      baby: BABY_ID,
      getDb: async () => db,
      request,
      isOnline: () => online,
      isHidden: () => hidden,
      now: () => nowMs,
      setTimer: (fn, ms) => {
        const id = ++timerSeq;
        timers.set(id, { id, dueAt: nowMs + ms, fn });
        return id;
      },
      clearTimer: (id) => {
        if (id !== undefined) timers.delete(id);
      },
      createObjectURL: () => `blob:test-${++urlSeq}`,
      revokeObjectURL: (url) => { revokedUrls.push(url); },
      onState: (next) => { states.push(next); },
      onBusy: () => undefined,
    });
  }

  async function settle() {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function advance(ms: number) {
    const target = nowMs + ms;
    while (true) {
      let next: ScheduledTimer | null = null;
      for (const item of timers.values()) {
        if (item.dueAt <= target && (!next || item.dueAt < next.dueAt)) next = item;
      }
      if (!next) break;
      timers.delete(next.id);
      nowMs = Math.max(nowMs, next.dueAt);
      next.fn();
      await settle();
    }
    nowMs = target;
  }

  it("hydrates immediately from IndexedDB, sends known generation, and keeps photo on 204 unchanged without extra requests", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "12", jpeg("cached-v12"));
    const request = vi.fn(async (_change, _signal, revision?: string): Promise<PhotoValue> => ({
      blob: null,
      revision: "12",
      unchanged: revision === "12",
    }));

    const controller = makeController(request);
    controller.start();
    await settle();

    // Hydrated before the scheduled timer(0) remote request fired.
    expect(states[0]?.url).toBe("blob:test-1");
    expect(states[0]?.revision).toBe("12");
    expect(request).toHaveBeenCalledTimes(0);

    await advance(0);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(undefined, expect.any(AbortSignal), "12");
    expect(states[states.length - 1]?.url).toBe("blob:test-1");
    expect(revokedUrls).toHaveLength(0);

    await advance(REFRESH_MS - 1_000);
    expect(request).toHaveBeenCalledTimes(1);
    controller.stop();
  });

  it("updates IndexedDB cache once on generation mismatch (200) without triggering a request loop", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "1", jpeg("old-v1"));
    const request = vi.fn(async (): Promise<PhotoValue> => ({
      blob: jpeg("new-v2"),
      revision: "2",
    }));

    const controller = makeController(request);
    controller.start();
    await settle();
    await advance(0);

    expect(request).toHaveBeenCalledTimes(1);
    expect(states[states.length - 1]?.revision).toBe("2");
    const cached = await db.familyChildPhotoCache.get([FAMILY, BABY_ID]);
    expect(cached?.generation).toBe("2");
    expect(await db.localMutations.count()).toBe(0);

    await advance(REFRESH_MS - 1_000);
    expect(request).toHaveBeenCalledTimes(1);
    controller.stop();
  });

  it("deletes IndexedDB cache and clears UI on 204 deletion without looping", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "5", jpeg("to-delete"));
    const request = vi.fn(async (_change, _signal, revision?: string): Promise<PhotoValue> => ({
      blob: null,
      revision: "6",
      unchanged: revision === "6",
    }));

    const controller = makeController(request);
    controller.start();
    await settle();
    await advance(0);

    expect(request).toHaveBeenCalledTimes(1);
    expect(states[states.length - 1]?.url).toBeNull();
    expect(states[states.length - 1]?.revision).toBe("6");
    expect(await db.familyChildPhotoCache.get([FAMILY, BABY_ID])).toBeUndefined();
    controller.stop();
  });

  it("deletes IndexedDB cache, revokes UI, and stops all retries on PHOTO_ACCESS_DENIED (401/403/404)", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "8", jpeg("revoked"));
    const request = vi.fn(async (): Promise<PhotoValue> => {
      throw new Error("PHOTO_ACCESS_DENIED");
    });

    const controller = makeController(request);
    controller.start();
    await settle();
    await advance(0);

    expect(request).toHaveBeenCalledTimes(1);
    expect(states[states.length - 1]).toBeNull();
    expect(await db.familyChildPhotoCache.get([FAMILY, BABY_ID])).toBeUndefined();

    // Advance 5 minutes: zero retries allowed after PHOTO_ACCESS_DENIED.
    await advance(300_000);
    expect(request).toHaveBeenCalledTimes(1);
    controller.stop();
  });

  it("revokes UI and enforces bounded exponential backoff on transient failures (503/timeout) while preserving cache row", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "3", jpeg("v3"));
    const request = vi.fn(async (): Promise<PhotoValue> => {
      throw new Error("PHOTO_FAILED");
    });

    const controller = makeController(request);
    controller.start();
    await settle();
    await advance(0);

    expect(request).toHaveBeenCalledTimes(1);
    expect(states[states.length - 1]).toBeNull();
    expect(await db.familyChildPhotoCache.get([FAMILY, BABY_ID])).toBeDefined();

    // First backoff: 60s
    await advance(59_000);
    expect(request).toHaveBeenCalledTimes(1);

    await advance(1_000);
    expect(request).toHaveBeenCalledTimes(2);

    // Second backoff capped at MAX_BACKOFF_MS (120s)
    await advance(MAX_BACKOFF_MS - 1_000);
    expect(request).toHaveBeenCalledTimes(2);

    await advance(1_000);
    expect(request).toHaveBeenCalledTimes(3);
    controller.stop();
  });

  it("does not display cached photo while hidden or offline, and re-hydrates on foreground return", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "15", jpeg("bg-test"));
    const request = vi.fn(async (_change, _signal, revision?: string): Promise<PhotoValue> => ({
      blob: null,
      revision: "15",
      unchanged: revision === "15",
    }));

    hidden = true;
    const controller = makeController(request);
    controller.start();
    await settle();
    await advance(0);

    expect(states).toHaveLength(0);
    expect(request).toHaveBeenCalledTimes(0);

    // Return to foreground: hydrates immediately and revalidates once.
    hidden = false;
    controller.onVisible();
    await settle();
    expect(states[0]?.url).toBe("blob:test-1");

    await advance(0);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(undefined, expect.any(AbortSignal), "15");

    // Hiding the tab revokes the in-memory object URL.
    hidden = true;
    controller.hide();
    expect(states[states.length - 1]).toBeNull();
    controller.stop();
  });

  it("revokes a hydrated cached photo when LEASE_MS expires without server reconfirmation", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "16", jpeg("lease-test"));
    const request = vi.fn((_change, signal: AbortSignal): Promise<PhotoValue> => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));

    const controller = makeController(request);
    controller.start();
    await settle();
    expect(states[0]?.url).toBe("blob:test-1");

    await advance(0);
    expect(request).toHaveBeenCalledTimes(1);

    await advance(LEASE_MS - 1_000);
    expect(states[states.length - 1]?.url).toBe("blob:test-1");

    await advance(1_000);
    expect(states[states.length - 1]).toBeNull();
    expect(revokedUrls).toContain("blob:test-1");
    controller.stop();
  });

  it("does not re-display cached photo on foreground return while in transient-error backoff", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "17", jpeg("backoff-guard"));
    const request = vi.fn(async (): Promise<PhotoValue> => {
      throw new Error("PHOTO_FAILED");
    });

    const controller = makeController(request);
    controller.start();
    await settle();
    await advance(0);

    // Transient error revoked UI and entered 60s backoff.
    expect(request).toHaveBeenCalledTimes(1);
    expect(states[states.length - 1]).toBeNull();
    const stateCountAfterFail = states.length;

    // Hide and return 10s later (still inside 60s backoff window): must not re-paint cached photo.
    hidden = true;
    controller.hide();
    await advance(10_000);
    hidden = false;
    controller.onVisible();
    await settle();
    await advance(0);

    expect(states.slice(stateCountAfterFail).every((item) => item === null)).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    controller.stop();
  });

  it("invalidates cache on write conflict and keeps 45s lease bound", async () => {
    await writeFamilyChildPhotoCache(db, FAMILY, ACTOR, BABY_ID, "20", jpeg("v20"));
    const request = vi.fn(async (change): Promise<PhotoValue | null> => {
      if (change !== undefined) throw new Error("PHOTO_CONFLICT");
      return { blob: null, revision: "20", unchanged: true };
    });

    const controller = makeController(request);
    controller.start();
    await settle();
    await advance(0);

    await expect(controller.write(jpeg("new"), "20")).rejects.toThrow("PHOTO_CONFLICT");
    expect(await db.familyChildPhotoCache.get([FAMILY, BABY_ID])).toBeUndefined();
    expect(LEASE_MS).toBe(45_000);
    controller.stop();
  });
});
