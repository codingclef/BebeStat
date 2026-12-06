import { LOCAL_SCOPE_ID } from "./domain";

export const EXTRA_STORAGE_WORKER_URL = "/sw.js?records=8";

export async function canUseExtraStorage(scopeId: string) {
  if (scopeId === LOCAL_SCOPE_ID || typeof window === "undefined" || process.env.NODE_ENV !== "production") return true;
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const worker = registration?.active;
    if (!worker || !worker.scriptURL.endsWith(EXTRA_STORAGE_WORKER_URL)) return false;
    return await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timeout = window.setTimeout(() => finish(false), 400);
      function finish(ready: boolean) {
        window.clearTimeout(timeout);
        channel.port1.close();
        resolve(ready);
      }
      channel.port1.onmessage = (event: MessageEvent<unknown>) => finish(event.data === true);
      try {
        worker!.postMessage({ type: "CHECK_EXTRA_RECORD_STORAGE" }, [channel.port2]);
      } catch {
        finish(false);
      }
    });
  } catch {
    return false;
  }
}

export async function requireExtraStorage(scopeId: string) {
  if (!await canUseExtraStorage(scopeId)) throw new Error("EXTRA_RECORD_APP_UPDATE");
}
