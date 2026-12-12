import type { Locale } from "@/lib/domain";
import { getSupabaseClient } from "@/lib/supabase-client";

export type FeedingNotificationAvailability = "enabled" | "disabled" | "denied" | "unsupported" | "update-required";

function applicationServerKey(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

async function accessToken() {
  const client = await getSupabaseClient();
  const { data } = await client?.auth.getSession() ?? { data: { session: null } };
  if (!data.session) throw new Error("AUTH_REQUIRED");
  return data.session.access_token;
}

async function registration() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return null;
  const current = await navigator.serviceWorker.getRegistration("/");
  if (current?.active) return current;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3_000)),
  ]);
}

export async function supportsFeedingPush(worker: ServiceWorker) {
  const current = new MessageChannel();
  const legacy = new MessageChannel();
  return new Promise<boolean>((resolve) => {
    const timeout = window.setTimeout(() => finish(false), 1_500);
    function finish(available: boolean) {
      window.clearTimeout(timeout);
      current.port1.close();
      current.port2.close();
      legacy.port1.close();
      legacy.port2.close();
      resolve(available);
    }
    function probe(channel: MessageChannel, request: string) {
      channel.port1.onmessage = (event) => {
        if (event.data === "FEEDING_PUSH_V1") finish(true);
      };
      try {
        worker.postMessage(request, [channel.port2]);
      } catch { /* An unavailable worker reaches the same bounded deadline. */ }
    }
    probe(current, "FEEDING_PUSH_CAPABILITY");
    probe(legacy, "HARUWA_PUSH_CAPABILITY");
  });
}

export async function feedingNotificationAvailability(): Promise<FeedingNotificationAvailability> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const current = await registration();
  if (!current?.active || !await supportsFeedingPush(current.active)) return "update-required";
  return await current.pushManager.getSubscription() ? "enabled" : "disabled";
}

export async function enableFeedingNotifications(familyId: string, locale: Locale) {
  const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY;
  const current = await registration();
  if (!publicKey || !current?.active || !await supportsFeedingPush(current.active)) throw new Error("UPDATE_REQUIRED");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "PERMISSION_DENIED" : "PERMISSION_DISMISSED");

  const subscription = await current.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) });
  const serialized = subscription.toJSON();
  const response = await fetch("/api/notifications/subscription", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await accessToken()}` },
    body: JSON.stringify({ familyId, endpoint: subscription.endpoint, p256dh: serialized.keys?.p256dh, auth: serialized.keys?.auth, locale }),
  });
  if (!response.ok) {
    await subscription.unsubscribe().catch(() => false);
    throw new Error("SUBSCRIPTION_FAILED");
  }
}

export async function disableFeedingNotifications(bestEffort = false) {
  const current = await registration();
  const subscription = await current?.pushManager.getSubscription();
  if (!subscription) return;
  try {
    const response = await fetch("/api/notifications/subscription", {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await accessToken()}` },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
    if (!response.ok) throw new Error("SUBSCRIPTION_FAILED");
  } catch (cause) {
    if (!bestEffort) throw cause;
  }
  await subscription.unsubscribe().catch(() => false);
}
