import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const worker = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const registration = readFileSync(new URL("../components/ServiceWorkerRegistration.tsx", import.meta.url), "utf8");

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
});
