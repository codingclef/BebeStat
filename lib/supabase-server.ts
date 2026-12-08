import { createClient } from "@supabase/supabase-js";

const serverClientOptions = {
  db: { retry: false, timeout: 10_000 },
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
};

export function getServerConfig() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const inviteSecret = process.env.BEBESTAT_INVITE_SECRET ?? process.env.HARUWA_INVITE_SECRET;
  if (!supabaseUrl || !publishableKey || !serviceRoleKey || !inviteSecret) return null;
  return { supabaseUrl, publishableKey, serviceRoleKey, inviteSecret };
}

export function createAdminClient(config: NonNullable<ReturnType<typeof getServerConfig>>) {
  return createClient(config.supabaseUrl, config.serviceRoleKey, serverClientOptions);
}

export function createPublicClient(config: NonNullable<ReturnType<typeof getServerConfig>>) {
  return createClient(config.supabaseUrl, config.publishableKey, serverClientOptions);
}

export function createUserClient(config: NonNullable<ReturnType<typeof getServerConfig>>, accessToken: string) {
  return createClient(config.supabaseUrl, config.publishableKey, {
    ...serverClientOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

export function readBearerToken(request: Request) {
  const match = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}
