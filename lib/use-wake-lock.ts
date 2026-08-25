"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type WakeLockStatus = "idle" | "active" | "unavailable";
type WakeLockSentinelLike = EventTarget & { release: () => Promise<void>; released: boolean };
type NavigatorWithWakeLock = Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> } };

export function useWakeLock(enabled: boolean) {
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const [status, setStatus] = useState<WakeLockStatus>("idle");

  const release = useCallback(async () => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    if (sentinel && !sentinel.released) await sentinel.release().catch(() => undefined);
    setStatus("idle");
  }, []);

  const request = useCallback(async () => {
    if (document.visibilityState !== "visible") return false;
    const wakeLock = (navigator as NavigatorWithWakeLock).wakeLock;
    if (!wakeLock) {
      setStatus("unavailable");
      return false;
    }
    try {
      const sentinel = await wakeLock.request("screen");
      sentinelRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        sentinelRef.current = null;
        setStatus("idle");
      }, { once: true });
      setStatus("active");
      return true;
    } catch {
      setStatus("unavailable");
      return false;
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (enabled) void request();
      else void release();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [enabled, release, request]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && enabled) void request();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [enabled, request]);

  useEffect(() => () => { void release(); }, [release]);

  return { status, request, release };
}
