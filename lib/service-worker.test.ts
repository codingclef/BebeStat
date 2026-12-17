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

  it("keeps both notification capability protocols without constructing a private link", () => {
    expect(worker).toContain("FEEDING_PUSH_V1");
    expect(worker).toContain("BEBESTAT_GENERIC_FEEDING_PUSH_V2");
    expect(worker).not.toContain("event.notification.data");
    expect(worker).not.toContain(".navigate(");
    expect(registration).toContain('params.has("open", "feeding-alert")');
    expect(registration).toContain('params.delete("baby")');
    expect(registration).not.toContain('params.get("baby")');
  });

  it("waits for initial registration and keeps recoverable notification states actionable", () => {
    expect(notificationClient).toContain("navigator.serviceWorker.ready");
    expect(notificationSetting).toContain('status === "update-required" || status === "error"');
    expect(notificationSetting).not.toContain('status === "unsupported" || status === "update-required"}');
  });
});

describe("app shell installation", () => {
  function install(fetch: (path: string) => Promise<Response>, entries: Map<string, string>) {
    const installed = Promise.withResolvers<void>();
    const cache = {
      match: async (path: string) => entries.has(path) ? new Response(entries.get(path)) : undefined,
      put: async (path: string, response: Response) => { entries.set(path, await response.text()); },
    };
    runInNewContext(worker, {
      caches: { open: async () => cache }, fetch,
      self: { addEventListener: (type: string, listener: (event: { waitUntil: typeof installed.resolve }) => void) => {
        if (type === "install") listener({ waitUntil: installed.resolve });
      } },
    });
    return installed.promise;
  }

  it.each([
    { status: 200, hasCachedScript: false, publishes: true },
    { status: 503, hasCachedScript: false, publishes: false },
    { status: 503, hasCachedScript: true, publishes: true },
  ])("waits for the new shell asset (status $status, already cached $hasCachedScript)", async ({ status, hasCachedScript, publishes }) => {
    const script = "/_next/static/chunks/new-home.js";
    const oldShell = "previous home";
    const newShell = `<script src="${script}"></script>`;
    const entries = new Map([["/", oldShell]]);
    if (hasCachedScript) entries.set(script, "new script already cached");
    const scriptRequested = Promise.withResolvers<void>();
    const scriptResponse = Promise.withResolvers<Response>();
    const installed = install(async (path) => {
      if (path === "/") return new Response(newShell);
      if (path === script) {
        scriptRequested.resolve();
        return scriptResponse.promise;
      }
      return new Response("other asset");
    }, entries);

    await scriptRequested.promise;
    expect(entries.get("/")).toBe(oldShell);
    scriptResponse.resolve(new Response("new script", { status }));
    await installed;
    expect(entries.get("/")).toBe(publishes ? newShell : oldShell);
  });

  it("keeps the previous home when the new HTML download is interrupted after its headers", async () => {
    const entries = new Map([["/", "previous home"]]);
    const interrupted = new ReadableStream({
      start(controller) { controller.error(new Error("response body interrupted")); },
    });
    await install(async (path) => path === "/" ? new Response(interrupted) : new Response("other asset"), entries);
    expect(entries.get("/")).toBe("previous home");
    expect(entries.get("/rescue")).toBe("other asset");
  });
});

describe("app shell activation", () => {
  it("removes legacy notification keys but leaves the ready offline shell intact", async () => {
    const origin = "https://bebestat.test";
    const keys = [{ url: origin + "/" }, { url: origin + "/?open=feeding-alert&baby=fixture" },
      { url: origin + "/rescue" }, { url: origin + "/_next/static/test.js" }];
    const remove = vi.fn();
    const finished = Promise.withResolvers<unknown>();
    runInNewContext(worker, {
      URL, self: { location: { origin },
        addEventListener: (event: string, listener: (handle: { waitUntil: (promise: Promise<unknown>) => void }) => void) => {
          if (event === "activate") listener({ waitUntil: (promise) => { void promise.then(finished.resolve, finished.reject); } });
        },
      },
      caches: { keys: async () => ["bebestat-app-shell-v10"], delete: vi.fn(), open: async () => ({ keys: async () => keys, delete: remove }) },
    });
    await finished.promise;
    expect(remove).toHaveBeenCalledExactlyOnceWith(keys[1]);
  });
});

describe("home navigation when the network is slow", () => {
  const script = "/_next/static/chunks/main.js";
  const stylesheet = "/_next/static/css/main.css";
  const shell = `<link href="${stylesheet}" rel="stylesheet"><script src="${script}"></script>`;

  afterEach(() => { vi.useRealTimers(); });

  function navigate(path = "/", compatibleHome = true) {
    vi.useFakeTimers();
    const origin = "https://bebestat.test";
    const request = { method: "GET", mode: "navigate", url: origin + path };
    const network = Promise.withResolvers<Response>();
    const fetch = vi.fn(() => network.promise);
    const entries = new Map([["/", shell], [script, "script"], [stylesheet, "stylesheet"]]);
    const match = vi.fn<(key: string | typeof request, options?: { cacheName: string }) => Promise<Response | undefined>>(async (key) => {
      const path = typeof key === "string" ? key : new URL(key.url).pathname;
      const value = entries.get(path);
      if (value === undefined) return;
      const headers = path === "/" && compatibleHome ? { "X-BebeStat-Home-Shell": "1" } : undefined;
      return new Response(value, { headers });
    });
    const put = vi.fn();
    const response = Promise.withResolvers<Response>();
    const event = { request, respondWith: response.resolve };
    runInNewContext(worker, {
      URL, Request, Response, fetch, setTimeout, clearTimeout,
      caches: { match, open: async () => ({ put }) },
      self: { location: { origin }, addEventListener: (type: string, listener: (value: typeof event) => void) => {
        if (type === "fetch") listener(event);
      } },
    });
    return { request, response: response.promise, network, fetch, entries, match, put };
  }

  it("does not store a notification navigation or read its query as a cache key", async () => {
    const { request, network, response, match, put, entries, fetch } = navigate("/?open=feeding-alert&baby=fixture");
    entries.set("/", "cached shell");
    network.reject(new Error("offline"));
    await expect((await response).text()).resolves.toBe("cached shell");
    expect(match).not.toHaveBeenCalledWith(request, expect.anything());
    expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      url: "https://bebestat.test/", referrerPolicy: "no-referrer",
    }));
    expect(put).not.toHaveBeenCalled();
  });

  it("never stores an unrelated successful navigation with a query string", async () => {
    const { network, response, put } = navigate("/?example=public");
    network.resolve(new Response("live shell"));
    await expect((await response).text()).resolves.toBe("live shell");
    expect(put).not.toHaveBeenCalled();
  });

  it("caches only the canonical public response for a successful legacy app opening", async () => {
    const { network, response, put, fetch } = navigate("/?open=feeding-alert&baby=fixture");
    network.resolve(new Response("canonical shell"));
    await expect((await response).text()).resolves.toBe("canonical shell");
    const home = expect.objectContaining({ url: "https://bebestat.test/", referrerPolicy: "no-referrer" });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(home);
    expect(put).toHaveBeenCalledExactlyOnceWith(home, expect.any(Response));
  });

  it("uses and caches the network response when it wins before the deadline", async () => {
    const { request, network, fetch, response, match, put } = navigate();
    const fresh = new Response("fresh home");
    await vi.advanceTimersByTimeAsync(1_999);
    network.resolve(fresh);
    expect(await response).toBe(fresh);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(request);
    expect(match).not.toHaveBeenCalled();
    expect(put).toHaveBeenCalledExactlyOnceWith(request, expect.any(Response));
  });

  it("serves the prepared shell after two seconds and ignores a late network response", async () => {
    const { network, fetch, response, match, put, request } = navigate();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(match).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await (await response).text()).toBe(shell);
    const shellCache = { cacheName: "bebestat-app-shell-v10" };
    expect(match.mock.calls).toEqual([["/", shellCache], [stylesheet, shellCache], [script, shellCache]]);

    network.resolve(new Response("late home"));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(request);
    expect(put).not.toHaveBeenCalled();
  });

  it.each(["/", stylesheet, script])("keeps waiting for the network if %s is missing", async (path) => {
    const { network, fetch, response, entries } = navigate();
    entries.delete(path);
    const settled = vi.fn();
    void response.then(settled);
    await vi.advanceTimersByTimeAsync(3_500);
    expect(settled).not.toHaveBeenCalled();

    const fresh = new Response("late home");
    network.resolve(fresh);
    expect(await response).toBe(fresh);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps waiting if Cache Storage cannot read the shell", async () => {
    const { network, response, match } = navigate();
    match.mockRejectedValueOnce(new Error("Cache Storage unavailable"));
    const settled = vi.fn();
    void response.then(settled);
    await vi.advanceTimersByTimeAsync(3_500);
    expect(settled).not.toHaveBeenCalled();

    const fresh = new Response("late home");
    network.resolve(fresh);
    expect(await response).toBe(fresh);
  });

  it("keeps waiting when a complete cached home does not declare current storage support", async () => {
    const { network, response } = navigate("/", false);
    const settled = vi.fn();
    void response.then(settled);
    await vi.advanceTimersByTimeAsync(3_500);
    expect(settled).not.toHaveBeenCalled();

    const fresh = new Response("fresh home");
    network.resolve(fresh);
    expect(await response).toBe(fresh);
  });

  it("uses the network if it responds while the cache lookup is still pending", async () => {
    const { network, response, match, put } = navigate();
    const lookup = Promise.withResolvers<undefined>();
    match.mockReturnValueOnce(lookup.promise);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(match).toHaveBeenCalledTimes(1);

    const fresh = new Response("fresh home");
    network.resolve(fresh);
    expect(await response).toBe(fresh);
    lookup.resolve(undefined);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("uses the existing cache fallback immediately when the network rejects", async () => {
    const { network, response, match, request } = navigate("/", false);
    network.reject(new Error("offline"));
    expect(await (await response).text()).toBe(shell);
    expect(match).toHaveBeenCalledExactlyOnceWith(request, { cacheName: "bebestat-app-shell-v10" });
  });

  it.each(["/rescue", "/?example=public"])("keeps the normal network wait for %s", async (path) => {
    const { network, response, match } = navigate(path);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(match).not.toHaveBeenCalled();

    const fresh = new Response("fresh page");
    network.resolve(fresh);
    expect(await response).toBe(fresh);
  });
});

describe("generic feeding notifications", () => {
  const origin = "https://bebestat.test";
  interface FixtureEvent { data?: { json: () => unknown }, notification?: { close: () => void }, waitUntil: (work: Promise<unknown>) => void }

  function fixture(windows: Array<{ url: string; focus: () => Promise<unknown> }> = []) {
    const handlers = new Map<string, (event: FixtureEvent) => void>();
    const showNotification = vi.fn();
    const openWindow = vi.fn();
    const close = vi.fn();
    runInNewContext(worker, {
      URL,
      self: { location: { origin }, registration: { showNotification },
        addEventListener: (type: string, handler: (event: FixtureEvent) => void) => handlers.set(type, handler) },
      clients: { matchAll: async () => windows, openWindow },
    });
    const deliver = (data: unknown) => new Promise((resolve, reject) => {
      handlers.get("push")?.({ data: { json: () => data }, waitUntil: (p) => void p.then(resolve, reject) });
    });
    const click = () => new Promise((resolve, reject) => {
      const notification = { close, get data() { throw new Error("historical metadata is not usable"); } };
      handlers.get("notificationclick")?.({ notification, waitUntil: (p) => void p.then(resolve, reject) });
    });
    return { deliver, click, showNotification, openWindow, close };
  }

  it("shows separate legacy and generic notices without carrying names, tags, or linked IDs", async () => {
    const { deliver, showNotification } = fixture();
    await deliver({ title: "BebeStat 수유 알림", body: "Synthetic legacy text", babyId: "fixture" });
    await deliver({ kind: "feeding-reminder", locale: "ja" });
    await deliver({ title: "An unknown title", body: "An unknown body" });
    expect(showNotification.mock.calls).toEqual([
      ["BebeStat 수유 알림", { body: "앱에서 최근 수유 기록을 확인해 보세요.", icon: "/bebestat-icon-192.png", badge: "/bebestat-notification-badge.png" }],
      ["BebeStat 授乳のお知らせ", { body: "アプリで最近の授乳記録を確認してください。", icon: "/bebestat-icon-192.png", badge: "/bebestat-notification-badge.png" }],
    ]);
  });

  it("focuses only the public app root and does not navigate a current draft", async () => {
    const unsafe = vi.fn();
    const navigate = vi.fn();
    const app = { url: origin + "/?example=public#draft", focus: vi.fn().mockResolvedValue({}), navigate };
    const { click, openWindow, close } = fixture([{ url: origin + "/rescue", focus: unsafe }, app]);
    await click();
    expect(app.focus).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
    expect(unsafe).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("tries another matching app root before opening a window if the first app root closes", async () => {
    const closing = vi.fn().mockRejectedValue(new Error("closed"));
    const next = vi.fn().mockResolvedValue({});
    const { click, openWindow } = fixture([
      { url: origin + "/", focus: closing },
      { url: origin + "/#draft", focus: next },
    ]);
    await click();
    expect(closing).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledOnce();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("opens a plain home when no same-origin app root is open or focus has failed", async () => {
    const unexpected = vi.fn();
    const past = fixture([
      { url: origin + "/rescue?example=public#draft", focus: unexpected },
      { url: "https://unrelated.example.invalid/", focus: unexpected },
    ]);
    await past.click();
    expect(unexpected).not.toHaveBeenCalled();
    expect(past.openWindow).toHaveBeenCalledExactlyOnceWith(origin + "/");
    const closing = fixture([{ url: origin + "/", focus: vi.fn().mockRejectedValue(new Error("closed")) }]);
    await closing.click();
    expect(closing.openWindow).toHaveBeenCalledExactlyOnceWith(origin + "/");
    const cold = fixture();
    await cold.click();
    expect(cold.openWindow).toHaveBeenCalledExactlyOnceWith(origin + "/");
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
    const modern = vi.fn();
    for (const listener of listeners) listener({ data: "BEBESTAT_GENERIC_FEEDING_PUSH_CAPABILITY", ports: [{ postMessage: modern }] });
    expect(modern).toHaveBeenCalledExactlyOnceWith("BEBESTAT_GENERIC_FEEDING_PUSH_V2");
  });
});
