import { LOCAL_SCOPE_ID } from "./domain";

export const EXTRA_STORAGE_WORKER_URL = "/sw.js?records=10&storage=bebestat";
export type ExtraStorageVersion = 0 | 8 | 9 | 10;

export async function extraStorageVersion(scopeId: string): Promise<ExtraStorageVersion> {
  if (scopeId === LOCAL_SCOPE_ID || typeof window === "undefined" || process.env.NODE_ENV !== "production") return 10;
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const worker = registration?.active;
    if (!worker) return 0;
    const version = worker.scriptURL.endsWith(EXTRA_STORAGE_WORKER_URL) || worker.scriptURL.endsWith("/sw.js?records=10") ? 10
      : worker.scriptURL.endsWith("/sw.js?records=9") ? 9 : worker.scriptURL.endsWith("/sw.js?records=8") ? 8 : 0;
    if (version === 0) return 0;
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
    }) ? version : 0;
  } catch {
    return 0;
  }
}

export async function requireExtraStorage(scopeId: string, solidFood = false) {
  if (await extraStorageVersion(scopeId) < (solidFood ? 9 : 8)) throw new Error("EXTRA_RECORD_APP_UPDATE");
}
