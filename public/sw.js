const CACHE_NAME = "bebestat-app-shell-v3";
const APP_SHELL = [
  "/",
  "/rescue",
  "/manifest.webmanifest",
  "/bebestat-icon-32.png",
  "/bebestat-icon-192.png",
  "/bebestat-icon-512.png",
  "/bebestat-icon-maskable.png",
  "/bebestat-apple-touch-icon.png",
];

async function cacheResponse(cache, request) {
  try {
    const response = await fetch(request, { cache: "reload" });
    if (response.ok) await cache.put(request, response.clone());
    return response.ok ? response : null;
  } catch {
    return null;
  }
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const shellResponse = await cacheResponse(cache, "/");
  await Promise.allSettled(APP_SHELL.filter((path) => path !== "/").map((path) => cacheResponse(cache, path)));
  if (!shellResponse) return;

  const html = await shellResponse.clone().text();
  const assetPaths = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => match[1])
    .filter((path) => path.startsWith("/_next/static/"));
  await Promise.allSettled([...new Set(assetPaths)].map((path) => cacheResponse(cache, path)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheAppShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => /^(?:haruwa|bebestat)-app-shell-/.test(key) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )),
  );
});

function isCacheableStaticAsset(request, url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith("/api/")) return false;
  if (url.pathname.startsWith("/_next/static/")) return true;
  return APP_SHELL.includes(url.pathname)
    && (request.destination === "image" || request.destination === "manifest");
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(async () => (
        await caches.match(request)
        ?? await caches.match("/")
        ?? Response.error()
      )),
    );
    return;
  }

  if (!isCacheableStaticAsset(request, url)) return;
  event.respondWith(
    caches.match(request).then((cached) => cached ?? fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    })),
  );
});
