"use client";

import { useEffect } from "react";
import { EXTRA_STORAGE_WORKER_URL } from "@/lib/extra-storage";

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (window.location.pathname === "/") {
      const params = new URLSearchParams(window.location.search);
      if (params.has("open", "feeding-alert")) {
        params.delete("open");
        params.delete("baby");
        // A historical notification may reopen the app before login. Keep unrelated state, not its alert marker.
        const search = params.size ? `?${params}` : "";
        window.history.replaceState(window.history.state, "", `/${search}${window.location.hash}`);
      }
    }
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    // Deliberately do not call update(), skipWaiting(), or reload here.
    // A new worker waits until every existing BebeStat page has closed, which
    // protects pending IndexedDB writes and active feeding timers.
    void navigator.serviceWorker.register(EXTRA_STORAGE_WORKER_URL, {
      scope: "/",
      updateViaCache: "none",
    }).catch(() => undefined);
  }, []);

  return null;
}
