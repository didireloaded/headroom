importScripts("/push.js");
const cacheName = "headroom-v19",
  files = [
    "/",
    "/style.css",
    "/privacy.html",
    "/app.js",
    "/assistant.js",
    "/push.js",
    "/records.js",
    "/cloud.js",
    "/account.js",
    "/sync.js",
    "/money.js",
    "/bills.js",
    "/icons.js",
    "/192.png",
    "/512.png",
    "/app.webmanifest",
  ];
self.oninstall = (e) =>
  e.waitUntil(caches.open(cacheName).then((c) => c.addAll(files)));
self.onactivate = (event) =>
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => /^headroom-v\d+$/.test(key) && key !== cacheName)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
self.onfetch = (e) => {
  let u = new URL(e.request.url);
  if (
    u.origin === location.origin &&
    (files.includes(u.pathname) || u.pathname === "/index.html" || u.pathname === "/privacy") &&
    e.request.method === "GET"
  )
    e.respondWith(
      caches.open(cacheName).then(async (cache) => {
        const path = u.pathname === "/index.html" ? "/" :
          u.pathname === "/privacy" ? "/privacy.html" : u.pathname;
        const response = await cache.match(path);
        if (!response) return fetch(e.request);
        // Sites redirects .html URLs. Navigations cannot reuse redirected responses.
        if (response.redirected && e.request.mode === "navigate")
          return new Response(response.body, { headers: response.headers });
        return response;
      }),
    );
};
const assets = [
  "encoder.onnx",
  "intents.json",
  "vocab.txt",
  "ort-wasm.wasm",
  "ort.wasm.min.js",
  "understand.js",
].map((x) => "/ai/" + x);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    u.origin !== location.origin ||
    !assets.includes(u.pathname) ||
    e.request.method !== "GET"
  )
    return;
  e.respondWith(
    (async () => {
      const cache = await caches.open("headroom-language-1");
      const cached = await cache.match(e.request);
      if (cached) return cached;
      const result = await fetch(e.request);
      if (result.ok) await cache.put(e.request, result.clone()).catch(() => {});
      return result;
    })(),
  );
});
