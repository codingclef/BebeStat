const CACHE_NAME = "bebestat-app-shell-v10";
const HOME_NETWORK_WAIT_MS = 2_000;
const APP_SHELL = [
  "/",
  "/rescue",
  "/manifest.webmanifest",
  "/bebestat-icon-32.png",
  "/bebestat-icon-192.png",
  "/bebestat-icon-512.png",
  "/bebestat-icon-maskable.png",
  "/bebestat-apple-touch-icon.png",
  "/bebestat-notification-badge.png",
  "/outfits/clothes-v1.webp",
  "/outfits/layers-v1.webp",
  "/outfits/extras-v1.webp",
  "/outfits/socks-hats-v1.webp",
  "/outfits/winter-v1.webp",
  "/outfits/cape-v2.webp",
  "/outfits/fleece-sleeper-v2.webp",
  "/outfits/gloves-v2.webp",
  "/outfits/light-quilt-v2.webp",
  "/outfits/mittens-v2.webp",
  "/outfits/padded-v2.webp",
  "/outfits/snowsuit-v2.webp",
  "/outfits/terry-sleeper-v2.webp",
  "/outfits/thick-cover-v2.webp",
  "/outfits/thick-two-way-v2.webp",
  "/outfits/towel-blanket-v2.webp",
  "/outfits/two-way-v2.webp",
  "/outfits/umbrella-v2.webp",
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

function appShellAssetPaths(html) {
  const paths = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => match[1])
    .filter((path) => path.startsWith("/_next/static/"));
  return [...new Set(paths)];
}

async function hasCachedShellAssets(assetPaths, match) {
  if (assetPaths.length === 0) return false;
  const assets = await Promise.all(assetPaths.map((path) => match(path)));
  return assets.every((response) => response?.ok);
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const shellResponse = await fetch("/", { cache: "reload" }).catch(() => null);
  await Promise.allSettled(APP_SHELL.filter((path) => path !== "/").map((path) => cacheResponse(cache, path)));
  if (!shellResponse?.ok) return;

  const html = await shellResponse.clone().text().catch(() => null);
  if (html === null) return;
  const assetPaths = appShellAssetPaths(html);
  await Promise.allSettled(assetPaths.map((path) => cacheResponse(cache, path)));
  // The active worker can still read this cache while the new worker installs.
  if (await hasCachedShellAssets(assetPaths, (path) => cache.match(path)).catch(() => false)) {
    await cache.put("/", shellResponse).catch(() => undefined);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheAppShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => /^((haruwa)|(bebestat))-app-shell-/.test(key) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "CHECK_EXTRA_RECORD_STORAGE" || !event.source?.id || !event.ports[0]) return;
  event.waitUntil(Promise.all([
    self.clients.matchAll({ type: "window" }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }),
  ]).then(([controlled, all]) => {
    const active = new Set(controlled.map((client) => client.id));
    active.add(event.source.id);
    const ready = all.every((client) => {
      const url = new URL(client.url);
      return url.origin !== self.location.origin || !["/", "/rescue"].includes(url.pathname) || active.has(client.id);
    });
    event.ports[0].postMessage(ready);
  }));
});

self.addEventListener("message", (event) => {
  if (event.data !== "CHECK_BEBESTAT_STORAGE_CUTOVER" || !event.source?.id || !event.ports[0]) return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    event.ports[0].postMessage(windows.length === 1 && windows[0].id === event.source.id);
  }));
});

function isCacheableStaticAsset(request, url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith("/api/")) return false;
  if (url.pathname.startsWith("/_next/static/")) return true;
  return APP_SHELL.includes(url.pathname)
    && (request.destination === "image" || request.destination === "manifest");
}

async function readReadyCachedHome() {
  const options = { cacheName: CACHE_NAME };
  const home = await caches.match("/", options);
  if (!home?.ok) return;

  const assetPaths = appShellAssetPaths(await home.clone().text());
  if (await hasCachedShellAssets(assetPaths, (path) => caches.match(path, options))) return home;
}

function waitForHomeResponse(network) {
  const online = network.then((response) => ({ response, fromCache: false }));
  let timeout;
  const cached = new Promise((resolve) => { timeout = setTimeout(resolve, HOME_NETWORK_WAIT_MS); })
    .then(readReadyCachedHome)
    .catch(() => undefined)
    .then((response) => response ? { response, fromCache: true } : online);
  return Promise.race([online, cached]).finally(() => clearTimeout(timeout));
}

async function respondToNavigation(request, isHomeNavigation) {
  try {
    const network = fetch(request);
    const { response, fromCache } = isHomeNavigation
      ? await waitForHomeResponse(network)
      : { response: await network, fromCache: false };
    if (!fromCache && response.ok) {
      const copy = response.clone();
      void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
    }
    return response;
  } catch {
    return await caches.match(request) ?? await caches.match("/") ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(respondToNavigation(request, url.href === `${self.location.origin}/`));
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

self.addEventListener("message", (event) => {
  if (event.data === "FEEDING_PUSH_CAPABILITY" || event.data === "HARUWA_PUSH_CAPABILITY") {
    event.ports[0]?.postMessage("FEEDING_PUSH_V1");
  }
});

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    const payload = event.data?.json();
    if (!payload || typeof payload.title !== "string" || typeof payload.body !== "string" || typeof payload.babyId !== "string") return;
    await self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/bebestat-icon-192.png",
      badge: "/bebestat-notification-badge.png",
      tag: `feeding-${payload.babyId}`,
      data: { babyId: payload.babyId },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const babyId = event.notification.data?.babyId;
  const target = `/?open=feeding-alert&baby=${encodeURIComponent(typeof babyId === "string" ? babyId : "")}`;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows[0];
    if (existing) {
      await existing.navigate(target);
      await existing.focus();
      return;
    }
    await clients.openWindow(target);
  })());
});
