"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getBebeStatDatabase, LOCAL_DATABASE_NAME, soleWindowCanMigrate } from "./device-database";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const LEGACY_AUTH_KEY = "haruwa-auth";
const AUTH_KEY = "bebestat-auth";
const AUTH_MIGRATION_MARKER = "bebestat-auth-migrated";

let client: Promise<SupabaseClient> | undefined;

export function migrateAuthSession(storage: Storage) {
  if (storage.getItem(AUTH_MIGRATION_MARKER) === "1") return;
  // Reserve the marker before the copy. Advancing it requires no extra quota.
  storage.setItem(AUTH_MIGRATION_MARKER, "0");
  const legacySession = storage.getItem(LEGACY_AUTH_KEY);
  if (legacySession && !storage.getItem(AUTH_KEY)) storage.setItem(AUTH_KEY, legacySession);
  storage.removeItem(LEGACY_AUTH_KEY);
  storage.setItem(AUTH_MIGRATION_MARKER, "1");
}

export function clearRetiredAuthSession(storage: Storage) {
  if (storage.getItem(AUTH_MIGRATION_MARKER) === "1" || storage.getItem(AUTH_KEY)) {
    storage.removeItem(LEGACY_AUTH_KEY);
    storage.setItem(AUTH_MIGRATION_MARKER, "1");
  }
}

export async function browserAuthStorage(storage: Storage, canMigrate: () => Promise<boolean>) {
  if (storage.getItem(AUTH_MIGRATION_MARKER) === "1") return { storageKey: AUTH_KEY };
  const current = storage.getItem(AUTH_KEY);
  if (!await canMigrate()) return { storageKey: current ? AUTH_KEY : LEGACY_AUTH_KEY };
  try {
    migrateAuthSession(storage);
    return { storageKey: AUTH_KEY };
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "QuotaExceededError")) throw error;
    // The SDK's own quota probe would discard even readable persisted tokens.
    // Keep the namespace readable and retain a refresh in this tab if it won't fit.
    const temporary = new Map<string, string>();
    return {
      storageKey: storage.getItem(AUTH_KEY) ? AUTH_KEY : LEGACY_AUTH_KEY,
      storage: {
        getItem: (key: string) => temporary.get(key) ?? storage.getItem(key),
        setItem(key: string, value: string) {
          try {
            storage.setItem(key, value);
            temporary.delete(key);
          } catch (cause) {
            if (!(cause instanceof DOMException && cause.name === "QuotaExceededError")) throw cause;
            temporary.set(key, value);
          }
        },
        removeItem(key: string) {
          storage.removeItem(key);
          temporary.delete(key);
        },
      },
    };
  }
}

export function isSupabaseConfigured() {
  return Boolean(supabaseUrl && supabasePublishableKey);
}

async function initializeSupabaseClient(url: string, publishableKey: string) {
  const db = await getBebeStatDatabase();
  let storage: Awaited<ReturnType<typeof browserAuthStorage>> = { storageKey: LEGACY_AUTH_KEY };
  if (db.name === LOCAL_DATABASE_NAME) {
    try {
      const choose = () => browserAuthStorage(window.localStorage, soleWindowCanMigrate);
      storage = await (navigator.locks ? navigator.locks.request(AUTH_MIGRATION_MARKER, choose) : choose());
    } catch (error) {
      // Supabase can still use its in-memory adapter when storage is forbidden.
      if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
      storage = { storageKey: AUTH_KEY };
    }
  }
  return createClient(url, publishableKey, {
    db: {
      retry: false,
      timeout: 10_000,
    },
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      ...storage,
    },
  });
}

export function getSupabaseClient() {
  if (!supabaseUrl || !supabasePublishableKey || typeof window === "undefined") return null;
  return client ??= initializeSupabaseClient(supabaseUrl, supabasePublishableKey);
}
