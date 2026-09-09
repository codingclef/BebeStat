import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
