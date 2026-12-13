"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const LEGACY_AUTH_KEY = "haruwa-auth";
const AUTH_KEY = "bebestat-auth";
const AUTH_MIGRATION_MARKER = "bebestat-auth-migrated";

let client: Promise<SupabaseClient> | undefined;

export function clearRetiredAuthSession(storage: Storage) {
  storage.removeItem(LEGACY_AUTH_KEY);
  storage.setItem(AUTH_MIGRATION_MARKER, "1");
}

export function isSupabaseConfigured() {
  return Boolean(supabaseUrl && supabasePublishableKey);
}

async function initializeSupabaseClient(url: string, publishableKey: string) {
  return createClient(url, publishableKey, {
    db: {
      retry: false,
      timeout: 10_000,
    },
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: AUTH_KEY,
    },
  });
}

export function getSupabaseClient() {
  if (!supabaseUrl || !supabasePublishableKey || typeof window === "undefined") return null;
  return client ??= initializeSupabaseClient(supabaseUrl, supabasePublishableKey);
}
