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
      URL, Response, fetch, setTimeout, clearTimeout,
      caches: { match, open: async () => ({ put }) },
      self: { location: { origin }, addEventListener: (type: string, listener: (value: typeof event) => void) => {
        if (type === "fetch") listener(event);
      } },
    });
    return { request, response: response.promise, network, fetch, entries, match, put };
  }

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
    expect(match).toHaveBeenCalledExactlyOnceWith(request);
  });

  it.each(["/rescue", "/?open=feeding-alert"])("keeps the normal network wait for %s", async (path) => {
    const { network, response, match } = navigate(path);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(match).not.toHaveBeenCalled();

    const fresh = new Response("fresh page");
    network.resolve(fresh);
    expect(await response).toBe(fresh);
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
