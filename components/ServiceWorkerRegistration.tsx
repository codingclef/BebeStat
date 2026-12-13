"use client";

import { useEffect } from "react";

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    // Deliberately do not call update(), skipWaiting(), or reload here.
    // A new worker waits until every existing BebeStat page has closed, which
    // protects pending IndexedDB writes and active feeding timers.
    void navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    }).catch(() => undefined);
  }, []);

  return null;
}
