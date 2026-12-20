"use client";

import { liveQuery } from "dexie";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHILD_PHOTO_BYTES, CHILD_PHOTO_EXPECTED_GENERATION, CHILD_PHOTO_GENERATION } from "./child-photo";
import { readDeviceChildPhoto, writeDeviceChildPhoto } from "./child-photo-device";
import { getBebeStatDatabase } from "./device-database";
import { getSupabaseClient } from "./supabase-client";

type PhotoTarget = { baby: string; family: string | null; actor: string | null };
type PhotoValue = { blob: Blob | null; revision: string; unchanged?: boolean };
type PhotoState = { key: string; url: string | null; revision: string };

const REFRESH_MS = 30_000;
const LEASE_MS = 45_000;
const MIN_READ_GAP_MS = 5_000;

async function remotePhoto(
  target: PhotoTarget,
  change: Blob | null | undefined,
  signal: AbortSignal,
  revision?: string,
): Promise<PhotoValue | null> {
  const client = await getSupabaseClient();
  const { data } = (await client?.auth.getSession()) ?? {};
  const session = data?.session;
  signal.throwIfAborted();
  if (!target.family || !navigator.onLine || !session || session.user.id !== target.actor) throw new Error("PHOTO_FAILED");

  const method = change === undefined ? "GET" : change === null ? "DELETE" : "PUT";
  const headers: Record<string, string> = {
    Authorization: `Bearer ${session.access_token}`,
    "X-BebeStat-Family": target.family,
    "X-BebeStat-Child": target.baby,
  };
  if (change) headers["Content-Type"] = "image/jpeg";
  if (revision) headers[method === "GET" ? "X-BebeStat-Known-Generation" : CHILD_PHOTO_EXPECTED_GENERATION] = revision;

  const response = await fetch("/api/child-photo", {
    method, headers, body: change ?? null, cache: "no-store", credentials: "omit", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  if (response.status === 409) throw new Error("PHOTO_CONFLICT");
  if ([401, 403, 404].includes(response.status)) throw new Error("PHOTO_ACCESS_DENIED");
  if (!response.ok) throw new Error("PHOTO_FAILED");
  if (method !== "GET") return null;
  const current = response.headers.get(CHILD_PHOTO_GENERATION);
  if (!current || !/^\d{1,19}$/.test(current)) throw new Error("PHOTO_FAILED");
  if (response.status === 204) return { blob: null, revision: current, unchanged: revision === current };
  if (response.headers.get("Content-Type") !== "image/jpeg") throw new Error("PHOTO_FAILED");
  const blob = await response.blob();
  if (blob.size < 4 || blob.size > CHILD_PHOTO_BYTES) throw new Error("PHOTO_FAILED");
  return { blob, revision: current };
}

type PhotoSession = {
  key: string;
  write: (blob: Blob | null, revision: string) => Promise<void>;
};

export function useChildPhoto(target: PhotoTarget | null) {
  const family = target?.family ?? null;
  const actor = target?.actor ?? null;
  const baby = target?.baby ?? null;
  const key = baby && (family ? actor !== null : actor === null)
    ? JSON.stringify([family, actor, baby])
    : null;
  const session = useRef<PhotoSession | null>(null);
  const [state, setState] = useState<PhotoState | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!key || !baby) return;
    const current: PhotoTarget = { family, actor, baby };
    let url: string | null = null;
    let revision: string | undefined;
    let read: AbortController | null = null;
    let write: AbortController | null = null;
    let refresh: number | undefined;
    let expiry: number | undefined;
    let nextRead = 0;
    let delay = REFRESH_MS;
    let stopped = false;
    let suspended = false;
    let accessDenied = false;

    const revoke = () => {
      window.clearTimeout(expiry);
      if (url) URL.revokeObjectURL(url);
      url = null;
      revision = undefined;
      setState(value => value?.key === key ? null : value);
    };
    const renewLease = () => {
      window.clearTimeout(expiry);
      expiry = window.setTimeout(revoke, LEASE_MS);
    };
    const display = (value: PhotoValue | null) => {
      if (!value) return revoke();
      if (!value.unchanged || !url) {
        if (url) URL.revokeObjectURL(url);
        url = value.blob ? URL.createObjectURL(value.blob) : null;
      }
      revision = value.revision;
      setState({ key, url, revision });
      if (family) renewLease();
    };

    const canRead = () => !stopped && !suspended && navigator.onLine && !document.hidden;
    function schedule(wait: number) {
      window.clearTimeout(refresh);
      if (canRead() && !accessDenied) refresh = window.setTimeout(() => void load(), wait);
    }
    async function load() {
      if (!canRead() || accessDenied || read || write) return;
      const wait = nextRead - performance.now();
      if (wait > 0) return schedule(wait);
      nextRead = performance.now() + MIN_READ_GAP_MS;
      const controller = new AbortController();
      read = controller;
      const known = url ? revision : undefined;
      try {
        const value = await remotePhoto(current, undefined, controller.signal, known);
        if (controller.signal.aborted || !canRead()) return;
        // The lease may expire during a conditional request. A response
        // without bytes cannot make an expired Blob visible again.
        if (value?.unchanged && (!url || revision !== known)) {
          delay = MIN_READ_GAP_MS;
        } else {
          display(value);
          delay = REFRESH_MS;
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          revoke();
          if (error instanceof Error && error.message === "PHOTO_ACCESS_DENIED") {
            accessDenied = true;
            return;
          }
          delay = Math.min(delay * 2, 120_000);
          nextRead = performance.now() + delay;
        }
      } finally {
        if (read === controller) read = null;
        if (!controller.signal.aborted) schedule(delay);
      }
    }
    function hide() {
      window.clearTimeout(refresh);
      read?.abort();
      read = null;
      write?.abort();
      revoke();
    }
    const onVisible = () => {
      if (document.hidden) hide();
      else {
        accessDenied = false;
        void load();
      }
    };
    const onPageHide = () => {
      suspended = true;
      hide();
    };
    const onPageShow = () => {
      suspended = false;
      onVisible();
    };
    const photoSession: PhotoSession = {
      key,
      async write(blob, expectedRevision) {
        if (stopped || write || (family && !canRead())) throw new Error("PHOTO_FAILED");
        if (blob && (blob.type !== "image/jpeg" || blob.size < 4 || blob.size > CHILD_PHOTO_BYTES)) throw new Error("PHOTO_FAILED");
        read?.abort();
        read = null;
        const controller = new AbortController();
        write = controller;
        setBusyKey(key);
        try {
          if (family) {
            await remotePhoto(current, blob, controller.signal, expectedRevision);
            controller.signal.throwIfAborted();
            revoke();
          } else {
            const saved = await writeDeviceChildPhoto(await getBebeStatDatabase(), baby, expectedRevision, blob, controller.signal);
            if (!stopped) display(saved);
          }
        } finally {
          write = null;
          if (!stopped) {
            setBusyKey(null);
            if (family && canRead()) void load();
          }
        }
      },
    };
    session.current = photoSession;

    let unsubscribeAuth: (() => void) | undefined;
    const device = family ? null : liveQuery(async () => {
      return readDeviceChildPhoto(await getBebeStatDatabase(), baby);
    }).subscribe({
      next: value => { if (!stopped) display(value); },
      error: () => { if (!stopped) revoke(); },
    });
    if (family) {
      schedule(0);
      window.addEventListener("offline", hide);
      window.addEventListener("online", onVisible);
      window.addEventListener("pagehide", onPageHide);
      window.addEventListener("pageshow", onPageShow);
      document.addEventListener("visibilitychange", onVisible);
      void Promise.resolve(getSupabaseClient()).then(client => {
        if (!client || stopped) return;
        const { data: { subscription } } = client.auth.onAuthStateChange((event, authSession) => {
          if (event === "SIGNED_OUT" || (authSession && authSession.user.id !== actor)) {
            stopped = true;
            hide();
          }
        });
        unsubscribeAuth = () => subscription.unsubscribe();
      }).catch(() => {
        stopped = true;
        hide();
      });
    }
    return () => {
      stopped = true;
      if (session.current === photoSession) session.current = null;
      device?.unsubscribe();
      unsubscribeAuth?.();
      window.removeEventListener("offline", hide);
      window.removeEventListener("online", onVisible);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
      hide();
      setBusyKey(value => value === key ? null : value);
    };
  }, [key, family, actor, baby]);

  const change = useCallback((blob: Blob | null, revision: string) => {
    const current = session.current;
    if (!key || current?.key !== key) return Promise.reject(new Error("PHOTO_FAILED"));
    return current.write(blob, revision);
  }, [key]);

  const visible = state?.key === key ? state : null;
  return {
    url: visible?.url ?? null,
    revision: visible?.revision ?? null,
    busy: key !== null && busyKey === key,
    change,
  };
}
