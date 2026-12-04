"use strict";

const CACHE_PREFIX = "sms-audit-lab-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v14`;
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./messages.json",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];
const optionalAsset = "./conversations.json";
const assetURLs = new Set([...ASSETS, optionalAsset].map((asset) => new URL(asset, self.registration.scope).href));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
    await cache.addAll(ASSETS);
    try {
      const response = await fetch(optionalAsset);
      if (response.ok) await cache.put(optionalAsset, response);
      else console.warn(`Optional conversation data is unavailable (HTTP ${response.status}); the included history will be used.`);
    } catch (error) {
      console.warn("Optional conversation data could not be cached; the included history will be used.", error);
    }
  }));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  if (!assetURLs.has(url.href)) return;
  event.respondWith(caches.open(CACHE_NAME).then(async (cache) => {
    const cached = await cache.match(url.href);
    return cached || fetch(event.request);
  }));
});
