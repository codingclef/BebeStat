import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { supportsFeedingPush } from "./feeding-notifications-client";

const worker = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const registration = readFileSync(new URL("../components/ServiceWorkerRegistration.tsx", import.meta.url), "utf8");
const notificationClient = readFileSync(new URL("./feeding-notifications-client.ts", import.meta.url), "utf8");
const notificationSetting = readFileSync(new URL("../components/FeedingNotificationSetting.tsx", import.meta.url), "utf8");

describe("service worker safety policy", () => {
  it("never force-activates or reloads an app with local work", () => {
    expect(worker).not.toContain("skipWaiting");
    expect(registration).not.toMatch(/\.update\s*\(/);
    expect(registration).not.toContain("window.location.reload");
  });

  it("excludes API responses and external origins from Cache Storage", () => {
    expect(worker).toContain('url.pathname.startsWith("/api/")');
    expect(worker).toContain("url.origin !== self.location.origin");
    expect(worker).not.toContain("indexedDB.deleteDatabase");
  });

  it("precaches the production Next.js shell assets needed by the first offline reopen", () => {
    expect(worker).toContain("precacheAppShell");
    expect(worker).toContain('path.startsWith("/_next/static/")');
    expect(worker).toContain("Promise.allSettled");
    expect(worker).toContain("cache.put(request, response.clone())");
  });

  it("shows feeding push notifications and returns to the selected baby", () => {
    expect(worker).toContain('addEventListener("push"');
    expect(worker).toContain('addEventListener("notificationclick"');
    expect(worker).toContain("FEEDING_PUSH_V1");
    expect(worker).toContain("open=feeding-alert");
  });

  it("waits for initial registration and keeps recoverable notification states actionable", () => {
    expect(notificationClient).toContain("navigator.serviceWorker.ready");
    expect(notificationSetting).toContain('status === "update-required" || status === "error"');
    expect(notificationSetting).not.toContain('status === "unsupported" || status === "update-required"}');
  });
});

describe("feeding notification capability across releases", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function notificationWorker(supported?: string) {
    const postMessage = vi.fn((request: string, [reply]: MessagePort[]) => {
      if (request === supported) reply.postMessage("FEEDING_PUSH_V1");
    });
    return { worker: { postMessage } as unknown as ServiceWorker, postMessage };
  }

  it.each(["FEEDING_PUSH_CAPABILITY", "HARUWA_PUSH_CAPABILITY"])("receives a response from a worker that understands %s", async (request) => {
    vi.stubGlobal("window", globalThis);
    const { worker, postMessage } = notificationWorker(request);
    expect(await supportsFeedingPush(worker)).toBe(true);
    expect(postMessage.mock.calls.map(([message]) => message)).toEqual(["FEEDING_PUSH_CAPABILITY", "HARUWA_PUSH_CAPABILITY"]);
  });

  it("ends both probes at the original deadline if the worker does not respond", async () => {
    vi.stubGlobal("window", globalThis);
    vi.useFakeTimers();
    const { worker, postMessage } = notificationWorker();
    const available = supportsFeedingPush(worker);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await available).toBe(false);
    expect(postMessage).toHaveBeenCalledTimes(2);
  });

  it("answers both old and current pages from the updated worker", () => {
    type Listener = (event: { data: string; ports: { postMessage: (value: string) => void }[] }) => void;
    const listeners: Listener[] = [];
    runInNewContext(worker, {
      self: { addEventListener: (type: string, listener: Listener) => { if (type === "message") listeners.push(listener); } },
    });
    for (const data of ["HARUWA_PUSH_CAPABILITY", "FEEDING_PUSH_CAPABILITY"]) {
      const postMessage = vi.fn();
      for (const listener of listeners) listener({ data, ports: [{ postMessage }] });
      expect(postMessage).toHaveBeenCalledExactlyOnceWith("FEEDING_PUSH_V1");
    }
  });
});
