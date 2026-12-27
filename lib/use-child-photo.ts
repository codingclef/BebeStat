"use client";

import { liveQuery } from "dexie";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHILD_PHOTO_BYTES, CHILD_PHOTO_EXPECTED_GENERATION, CHILD_PHOTO_GENERATION } from "./child-photo";
import {
  clearFamilyChildPhotoCacheForActor,
  deleteFamilyChildPhotoCache,
  readFamilyChildPhotoCache,
  writeFamilyChildPhotoCache,
} from "./child-photo-cache";
import { readDeviceChildPhoto, writeDeviceChildPhoto } from "./child-photo-device";
import { getBebeStatDatabase } from "./device-database";
import type { BebeStatDatabase } from "./local-db";
import { getSupabaseClient } from "./supabase-client";

type PhotoTarget = { baby: string; family: string | null; actor: string | null };
export type PhotoValue = { blob: Blob | null; revision: string; unchanged?: boolean };
export type PhotoState = { key: string; url: string | null; revision: string };

export const REFRESH_MS = 30_000;
export const LEASE_MS = 45_000;
export const MIN_READ_GAP_MS = 5_000;
export const MAX_BACKOFF_MS = 120_000;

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

export type FamilyPhotoControllerDeps = {
  key: string;
  family: string;
  actor: string;
  baby: string;
  getDb: () => Promise<BebeStatDatabase>;
  request: (change: Blob | null | undefined, signal: AbortSignal, revision?: string) => Promise<PhotoValue | null>;
  isOnline: () => boolean;
  isHidden: () => boolean;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => number;
  clearTimer: (id: number | undefined) => void;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  onState: (next: PhotoState | null) => void;
  onBusy: (busy: boolean) => void;
};

export function createFamilyPhotoController(deps: FamilyPhotoControllerDeps) {
  let url: string | null = null;
  let revision: string | undefined;
  let read: AbortController | null = null;
  let write: AbortController | null = null;
  let refresh: number | undefined;
  let expiry: number | undefined;
  let nextRead = 0;
  let delay = REFRESH_MS;
  let epoch = 0;
  let stopped = false;
  let suspended = false;
  let accessDenied = false;

  const removeCachedPhoto = async () => {
    try {
      await deleteFamilyChildPhotoCache(await deps.getDb(), deps.family, deps.baby);
    } catch {
      // IndexedDB cleanup errors must not break remote photo state transitions.
    }
  };

  const revoke = () => {
    deps.clearTimer(expiry);
    expiry = undefined;
    if (url) deps.revokeObjectURL(url);
    url = null;
    revision = undefined;
    deps.onState(null);
  };

  const renewLease = () => {
    deps.clearTimer(expiry);
    expiry = deps.setTimer(revoke, LEASE_MS);
  };

  const display = (value: PhotoValue | null) => {
    if (!value) return revoke();
    if (!value.unchanged || !url) {
      if (url) deps.revokeObjectURL(url);
      url = value.blob ? deps.createObjectURL(value.blob) : null;
    }
    revision = value.revision;
    deps.onState({ key: deps.key, url, revision });
    renewLease();
  };

  const canRead = () => !stopped && !suspended && deps.isOnline() && !deps.isHidden();

  function schedule(wait: number) {
    deps.clearTimer(refresh);
    refresh = undefined;
    if (canRead() && !accessDenied) refresh = deps.setTimer(() => void load(), wait);
  }

  async function hydrateAndLoad() {
    const myEpoch = epoch;
    const canHydrateFromCache = delay === REFRESH_MS && nextRead - deps.now() <= MIN_READ_GAP_MS;
    if (canHydrateFromCache && canRead() && !accessDenied && !read && !write && !url && revision === undefined) {
      try {
        const cached = await readFamilyChildPhotoCache(await deps.getDb(), deps.family, deps.actor, deps.baby);
        if (cached && epoch === myEpoch && canRead() && !accessDenied && !read && !write && !url && revision === undefined) {
          display(cached);
        }
      } catch {
        // Cache read failure must never block remote photo loading.
      }
    }
    if (epoch === myEpoch && !stopped && !accessDenied && !read && !write && canRead()) {
      schedule(0);
    }
  }

  async function load() {
    if (!canRead() || accessDenied || read || write) return;
    const wait = nextRead - deps.now();
    if (wait > 0) return schedule(wait);
    nextRead = deps.now() + MIN_READ_GAP_MS;
    const controller = new AbortController();
    read = controller;
    const known = url ? revision : undefined;
    try {
      const value = await deps.request(undefined, controller.signal, known);
      if (controller.signal.aborted || !canRead()) return;
      epoch += 1;
      // The lease may expire during a conditional request. A response
      // without bytes cannot make an expired Blob visible again.
      if (value?.unchanged && (!url || revision !== known)) {
        delay = MIN_READ_GAP_MS;
      } else {
        if (value) {
          if (value.blob) {
            try {
              await writeFamilyChildPhotoCache(
                await deps.getDb(),
                deps.family,
                deps.actor,
                deps.baby,
                value.revision,
                value.blob,
                controller.signal,
              );
            } catch {
              // Cache write failure must not revoke a valid remote photo or trigger backoff.
            }
            if (stopped || accessDenied || controller.signal.aborted || write || !canRead()) return;
          } else if (!value.unchanged) {
            await removeCachedPhoto();
            if (stopped || accessDenied || controller.signal.aborted || write || !canRead()) return;
          }
        }
        display(value);
        delay = REFRESH_MS;
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        epoch += 1;
        revoke();
        if (error instanceof Error && error.message === "PHOTO_ACCESS_DENIED") {
          accessDenied = true;
          await removeCachedPhoto();
          return;
        }
        delay = Math.min(delay * 2, MAX_BACKOFF_MS);
        nextRead = deps.now() + delay;
      }
    } finally {
      if (read === controller) read = null;
      if (!controller.signal.aborted && !accessDenied) schedule(delay);
    }
  }

  function hide() {
    epoch += 1;
    deps.clearTimer(refresh);
    refresh = undefined;
    read?.abort();
    read = null;
    write?.abort();
    revoke();
  }

  const onVisible = () => {
    if (deps.isHidden()) hide();
    else {
      accessDenied = false;
      void hydrateAndLoad();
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

  const onAuthInvalidated = () => {
    stopped = true;
    hide();
    void deps.getDb().then((db) => clearFamilyChildPhotoCacheForActor(db, deps.actor)).catch(() => undefined);
  };

  async function writePhoto(blob: Blob | null, expectedRevision: string) {
    if (stopped || write || !canRead()) throw new Error("PHOTO_FAILED");
    if (blob && (blob.type !== "image/jpeg" || blob.size < 4 || blob.size > CHILD_PHOTO_BYTES)) throw new Error("PHOTO_FAILED");
    epoch += 1;
    read?.abort();
    read = null;
    const controller = new AbortController();
    write = controller;
    deps.onBusy(true);
    try {
      await deps.request(blob, controller.signal, expectedRevision);
      controller.signal.throwIfAborted();
      await removeCachedPhoto();
      revoke();
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "PHOTO_ACCESS_DENIED") {
          accessDenied = true;
          await removeCachedPhoto();
          revoke();
        } else if (error.message === "PHOTO_CONFLICT") {
          await removeCachedPhoto();
        }
      }
      throw error;
    } finally {
      write = null;
      if (!stopped) {
        deps.onBusy(false);
        if (canRead() && !accessDenied) void load();
      }
    }
  }

  function stop() {
    stopped = true;
    hide();
  }

  return {
    start: () => void hydrateAndLoad(),
    hide,
    onVisible,
    onPageHide,
    onPageShow,
    onAuthInvalidated,
    write: writePhoto,
    stop,
  };
}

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

    if (family && actor) {
      let stopped = false;
      const controller = createFamilyPhotoController({
        key,
        family,
        actor,
        baby,
        getDb: getBebeStatDatabase,
        request: (change, signal, revision) => remotePhoto(current, change, signal, revision),
        isOnline: () => navigator.onLine,
        isHidden: () => document.hidden,
        now: () => performance.now(),
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: (id) => window.clearTimeout(id),
        createObjectURL: (blob) => URL.createObjectURL(blob),
        revokeObjectURL: (objectUrl) => URL.revokeObjectURL(objectUrl),
        onState: (next) => {
          setState(value => next ?? (value?.key === key ? null : value));
        },
        onBusy: (busy) => {
          setBusyKey(value => busy ? key : value === key ? null : value);
        },
      });
      const photoSession: PhotoSession = { key, write: controller.write };
      session.current = photoSession;

      let unsubscribeAuth: (() => void) | undefined;
      controller.start();
      window.addEventListener("offline", controller.hide);
      window.addEventListener("online", controller.onVisible);
      window.addEventListener("pagehide", controller.onPageHide);
      window.addEventListener("pageshow", controller.onPageShow);
      document.addEventListener("visibilitychange", controller.onVisible);
      void Promise.resolve(getSupabaseClient()).then(client => {
        if (!client || stopped) return;
        const { data: { subscription } } = client.auth.onAuthStateChange((event, authSession) => {
          if (event === "SIGNED_OUT" || (authSession && authSession.user.id !== actor)) {
            stopped = true;
            controller.onAuthInvalidated();
          }
        });
        unsubscribeAuth = () => subscription.unsubscribe();
      }).catch(() => {
        stopped = true;
        controller.stop();
      });

      return () => {
        stopped = true;
        if (session.current === photoSession) session.current = null;
        unsubscribeAuth?.();
        window.removeEventListener("offline", controller.hide);
        window.removeEventListener("online", controller.onVisible);
        window.removeEventListener("pagehide", controller.onPageHide);
        window.removeEventListener("pageshow", controller.onPageShow);
        document.removeEventListener("visibilitychange", controller.onVisible);
        controller.stop();
        setBusyKey(value => value === key ? null : value);
      };
    }

    let url: string | null = null;
    let write: AbortController | null = null;
    let stopped = false;

    const revoke = () => {
      if (url) URL.revokeObjectURL(url);
      url = null;
      setState(value => value?.key === key ? null : value);
    };
    const display = (value: PhotoValue | null) => {
      if (!value) return revoke();
      if (url) URL.revokeObjectURL(url);
      url = value.blob ? URL.createObjectURL(value.blob) : null;
      setState({ key, url, revision: value.revision });
    };

    const photoSession: PhotoSession = {
      key,
      async write(blob, expectedRevision) {
        if (stopped || write) throw new Error("PHOTO_FAILED");
        if (blob && (blob.type !== "image/jpeg" || blob.size < 4 || blob.size > CHILD_PHOTO_BYTES)) throw new Error("PHOTO_FAILED");
        const controller = new AbortController();
        write = controller;
        setBusyKey(key);
        try {
          const saved = await writeDeviceChildPhoto(await getBebeStatDatabase(), baby, expectedRevision, blob, controller.signal);
          if (!stopped) display(saved);
        } finally {
          write = null;
          if (!stopped) setBusyKey(null);
        }
      },
    };
    session.current = photoSession;

    const device = liveQuery(async () => {
      return readDeviceChildPhoto(await getBebeStatDatabase(), baby);
    }).subscribe({
      next: value => { if (!stopped) display(value); },
      error: () => { if (!stopped) revoke(); },
    });

    return () => {
      stopped = true;
      if (session.current === photoSession) session.current = null;
      device.unsubscribe();
      write?.abort();
      revoke();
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
