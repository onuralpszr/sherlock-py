/* Sherlock.py offline cache.
   Everything the site fetches from its own origin is kept (cache first), so after one visit the deck and the field kit
   work with no internet: venue Wi-Fi can fail and the demo still runs. The deck also asks for every file at once
   ("cache-all", the list is precache.json, written by the Pages workflow). BUILD is set per deploy, so a new deploy
   gets a fresh cache and the old one is deleted. */
const BUILD = "__BUILD__";
const CACHE = "sherlock-" + BUILD;
const DEV = BUILD.startsWith("__");  // not stamped by the deploy: local testing, so fresh files first and the cache only offline
const SHELL = [  // the page and its scripts; a deploy changes BUILD, so every visitor gets a fresh copy
  "./", "index.html", "detective.html", "manifest.webmanifest", "fonts/fonts.css",
  "css/deck.css", "css/slides.css", "css/mobile.css", "css/motion.css", "css/detective.css", "css/pip.css", "css/i18n.css",
  "js/data.js", "js/i18n.js", "js/i18n-tr.js", "js/deck.js", "js/mobile.js", "js/offline.js", "js/torch.js", "js/pip.js", "js/deduce.js", "js/live.js", "js/detective.js", "vendor/yolo/dist/index.js"];

self.addEventListener("install", e => {
  // cache: "reload" skips the browser HTTP cache, so a new deploy never stores the files of the old one
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("sherlock-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });  // index.html?deck and detective.html?goal=3 are the same file
    if (hit && !DEV) return hit;
    try {
      const res = await fetch(req);
      if (res.status === 200) cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (hit) return hit;
      if (req.mode === "navigate") return (await cache.match(new URL(req.url).pathname.endsWith("detective.html") ? "detective.html" : "index.html")) || Response.error();
      throw err;
    }
  })());
});

// the deck asks for everything (models, runtime, photos) so the talk never depends on the network
self.addEventListener("message", e => {
  if (e.data?.type !== "cache-all") return;
  const reply = msg => e.source?.postMessage(msg);
  e.waitUntil((async () => {
    let list;
    try { list = (await (await fetch("precache.json", { cache: "no-store" })).json()).files; }
    catch { reply({ type: "cache-done", done: 0, total: 0, error: "no precache.json" }); return; }
    const cache = await caches.open(CACHE);
    let done = 0, failed = 0;
    for (let i = 0; i < list.length; i += 6) {  // a few at a time
      await Promise.all(list.slice(i, i + 6).map(async f => {
        if (await cache.match(f)) return;
        try { await cache.add(new Request(f, { cache: "reload" })); } catch { failed++; }
      }));
      done = Math.min(list.length, i + 6);
      reply({ type: "cache-progress", done, total: list.length });
    }
    reply({ type: "cache-done", done, total: list.length, failed });
  })());
});
