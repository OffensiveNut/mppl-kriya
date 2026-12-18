const CACHE_VERSION = "kriyaekspor-v4";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PAGE_CACHE = `${CACHE_VERSION}-pages`;
const MEDIA_CACHE = `${CACHE_VERSION}-media`;

const PRECACHE_URLS = [
  "/",
  "/login",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/icons/icon.svg",
  "/icons/icon-maskable.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  );
}

function isNextChunk(pathname) {
  return pathname.startsWith("/_next/static/");
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/icons/") ||
    pathname === "/icon.svg" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt"
  );
}

function isRscRequest(request, url) {
  return (
    request.headers.get("RSC") === "1" ||
    request.headers.get("Next-Router-Prefetch") === "1" ||
    url.searchParams.has("_rsc")
  );
}

function rscCacheKey(origin, pathname) {
  return new Request(`${origin}/__rsc__${pathname}`);
}

function pageCacheKey(origin, pathname) {
  return new Request(`${origin}${pathname}`);
}

function extractStaticAssetPaths(html) {
  const found = new Set();
  const re = /\/_next\/static\/[^"'\s<>)]+/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    const clean = match[0].replace(/\\u0026/g, "&").replace(/[\\,]+$/, "");
    if (clean.length < 260) {
      found.add(clean);
    }
  }
  return Array.from(found);
}

let warmGeneration = 0;

async function warmRoutes(routes, generation) {
  const pageCache = await caches.open(PAGE_CACHE);
  const staticCache = await caches.open(STATIC_CACHE);
  const discoveredChunks = new Set();
  let warmedCount = 0;

  for (const rawRoute of routes) {
    if (generation !== warmGeneration) return warmedCount;
    if (typeof rawRoute !== "string" || !rawRoute.startsWith("/")) continue;
    const routeUrl = `${self.location.origin}${rawRoute}`;
    try {
      const htmlRes = await fetchWithTimeout(
        new Request(routeUrl, { credentials: "include" }),
        5000
      );
      if (generation !== warmGeneration) return warmedCount;
      if (htmlRes && htmlRes.status === 401) return warmedCount;
      if (htmlRes && htmlRes.ok && !htmlRes.redirected) {
        const cloneForCache = htmlRes.clone();
        const targetCache = rawRoute.startsWith("/dashboard")
          ? pageCache
          : staticCache;
        await targetCache.put(pageCacheKey(self.location.origin, rawRoute), cloneForCache);
        warmedCount += 1;

        const htmlText = await htmlRes.text().catch(() => "");
        for (const chunkPath of extractStaticAssetPaths(htmlText)) {
          discoveredChunks.add(chunkPath);
        }
      }
    } catch {
      // Ignore individual route warmup error
    }

    if (generation !== warmGeneration) return warmedCount;
    // Also warm Next.js App Router RSC payload so soft client navigations work offline
    try {
      const rscRes = await fetchWithTimeout(
        new Request(`${routeUrl}?_rsc=1`, {
          credentials: "include",
          headers: { RSC: "1" },
        }),
        4000
      );
      if (generation !== warmGeneration) return warmedCount;
      if (rscRes && rscRes.status === 401) return warmedCount;
      const rscFinalPath = rscRes?.url ? new URL(rscRes.url).pathname : rawRoute;
      if (rscRes && rscRes.ok && rscFinalPath !== "/login") {
        await pageCache.put(
          rscCacheKey(self.location.origin, rawRoute),
          rscRes.clone()
        );
      }
    } catch {
      // Ignore RSC warmup error
    }
  }

  // Cache all discovered /_next/static/* JS/CSS/font chunks
  const chunkList = Array.from(discoveredChunks);
  const batchSize = 6;
  for (let i = 0; i < chunkList.length; i += batchSize) {
    const slice = chunkList.slice(i, i + batchSize);
    await Promise.allSettled(
      slice.map(async (chunkPath) => {
        const chunkUrl = `${self.location.origin}${chunkPath}`;
        const existing = await staticCache.match(chunkUrl);
        if (existing) return;
        const res = await fetchWithTimeout(chunkUrl, 5000);
        if (res && res.ok) {
          await staticCache.put(chunkUrl, res.clone());
        }
      })
    );
  }

  return warmedCount;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) => cache.add(url).catch(() => undefined))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== STATIC_CACHE &&
                key !== PAGE_CACHE &&
                key !== MEDIA_CACHE
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "CLEAR_USER_CACHES") {
    warmGeneration += 1;
    event.waitUntil(
      Promise.all([caches.delete(PAGE_CACHE), caches.delete(MEDIA_CACHE)])
    );
    return;
  }

  if (data.type === "WARM_ROUTES" && Array.isArray(data.routes)) {
    const gen = warmGeneration;
    event.waitUntil(
      warmRoutes(data.routes, gen).then(async (routesCount) => {
        const payload = { type: "WARM_COMPLETE", routesCount };
        if (event.source && typeof event.source.postMessage === "function") {
          event.source.postMessage(payload);
        } else {
          const clients = await self.clients.matchAll({ type: "window" });
          for (const client of clients) {
            client.postMessage(payload);
          }
        }
      })
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (url.origin !== self.location.origin || request.method !== "GET") {
    return;
  }

  // 1. User-authorized media (2D blueprint SVGs, batch/QC photos): network-first with MEDIA_CACHE fallback.
  // MEDIA_CACHE is explicitly wiped on logout via CLEAR_USER_CACHES.
  if (url.pathname.startsWith("/api/media/")) {
    event.respondWith(
      fetchWithTimeout(request, 3000)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(MEDIA_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return (
            cached ||
            new Response(
              JSON.stringify({ error: "Media tidak tersedia offline.", offline: true }),
              {
                status: 503,
                headers: {
                  "Content-Type": "application/json",
                  "X-Kriya-Offline": "1",
                },
              }
            )
          );
        })
    );
    return;
  }

  // 2. Private JSON APIs: never cache in SW (hydrated via user-scoped IndexedDB in offline-cache.ts).
  // Fast timeout so offline state is detected promptly instead of hanging.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetchWithTimeout(request, 3500).catch(
        () =>
          new Response(
            JSON.stringify({
              error:
                "Sinyal terputus. Menampilkan data tersimpan di perangkat.",
              offline: true,
            }),
            {
              status: 503,
              headers: {
                "Content-Type": "application/json",
                "X-Kriya-Offline": "1",
              },
            }
          )
      )
    );
    return;
  }

  // 3. Immutable Next.js static chunks (/_next/static/*): cache-first for instant offline boots.
  if (isNextChunk(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // 4. Static icons, manifest, favicon: stale-while-revalidate.
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetchWithTimeout(request, 3000)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkPromise;
      })
    );
    return;
  }

  // 5. Next.js App Router soft-navigation RSC payloads: network-first (3s timeout) with normalized PAGE_CACHE fallback.
  if (isRscRequest(request, url)) {
    const key = rscCacheKey(url.origin, url.pathname);
    event.respondWith(
      fetchWithTimeout(request, 3000)
        .then((response) => {
          const finalPath = response?.url
            ? new URL(response.url).pathname
            : url.pathname;
          if (response && response.ok && finalPath !== "/login") {
            const copy = response.clone();
            caches.open(PAGE_CACHE).then((cache) => cache.put(key, copy));
          }
          return response;
        })
        .catch(async () => {
          const pageCache = await caches.open(PAGE_CACHE);
          const cachedRsc = await pageCache.match(key);
          if (cachedRsc) return cachedRsc;
          return new Response("Offline RSC", {
            status: 503,
            headers: { "X-Kriya-Offline": "1" },
          });
        })
    );
    return;
  }

  // 6. Full document navigations (including /dashboard/*): network-first (3s timeout) with normalized PAGE_CACHE fallback.
  if (request.mode === "navigate") {
    const normalizedKey = pageCacheKey(url.origin, url.pathname);
    event.respondWith(
      fetchWithTimeout(request, 3000)
        .then((response) => {
          if (response && response.ok && !response.redirected) {
            const copy = response.clone();
            const targetCache = url.pathname.startsWith("/dashboard")
              ? PAGE_CACHE
              : STATIC_CACHE;
            caches
              .open(targetCache)
              .then((cache) => cache.put(normalizedKey, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedPage =
            (await caches.match(normalizedKey)) ||
            (await caches.match(request)) ||
            (url.pathname.startsWith("/dashboard")
              ? await caches.match(pageCacheKey(url.origin, "/dashboard"))
              : null) ||
            (await caches.match(pageCacheKey(url.origin, "/")));
          return cachedPage || new Response("Offline", { status: 503 });
        })
    );
  }
});
