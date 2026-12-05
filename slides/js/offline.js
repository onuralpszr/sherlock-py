/* Offline cache (sw.js) for the published site. The deck on a laptop downloads everything once and shows a badge when
   it is safe to lose the network; phones keep what they use. Off on localhost (python -m http.server is local anyway)
   unless ?sw is in the link. */
(() => {
  if (!("serviceWorker" in navigator)) return;
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  if (location.protocol !== "https:" && !(local && /[?&]sw\b/.test(location.search))) {
    // a worker left over from a ?sw test would keep serving old files while you edit: remove it and its cache
    const was = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.getRegistrations()
      .then(rs => Promise.all(rs.map(r => r.unregister())))
      .then(() => window.caches ? caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("sherlock-")).map(k => caches.delete(k)))) : 0)
      .then(() => { if (was && !sessionStorage.getItem("sw-cleared")) { sessionStorage.setItem("sw-cleared", 1); location.reload(); } });
    return;
  }
  // the worker's link changes with every deploy (the build id is stamped in by the Pages workflow), so a CDN in front of
  // the site (Cloudflare caches sw.js for hours) can never hand out last deploy's worker
  const BUILD = "__BUILD__", SW = BUILD.startsWith("__") ? "sw.js" : "sw.js?v=" + BUILD;
  const deck = !!document.getElementById("stage");
  const badge = document.createElement("div");
  badge.id = "offline-badge";
  document.body.appendChild(badge);
  const show = (html, cls, ms) => {
    badge.innerHTML = html; badge.className = "on " + (cls || "");
    clearTimeout(badge.t);
    if (ms) badge.t = setTimeout(() => badge.className = cls || "", ms);
  };
  navigator.serviceWorker.addEventListener("message", e => {
    const d = e.data || {};
    if (d.type === "cache-progress") show(`<i class="ring" style="--p:${d.done / d.total}"></i>${t("saving for offline")} ${Math.round(d.done / d.total * 100)}%`, "busy");
    if (d.type === "cache-done" && !d.error) {
      localStorage.setItem("sherlock-offline", Date.now());
      show(`<i class="ok">✓</i>${t("works offline")}${d.failed ? ` (${t("{n} files missing", { n: d.failed })})` : ""}`, "done", 6000);
    }
  });
  // a new deploy: the new worker takes over, and the page reloads by itself if it just opened (or sits on the first
  // slide or the game's start card); in the middle of a talk it only offers a reload, it never jumps under the speaker
  const born = performance.now(), hadWorker = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadWorker || reloading) return;
    const idle = performance.now() - born < 20000 || (deck ? window.deck?.cur === 0 : document.getElementById("intro")?.classList.contains("on"));
    if (idle) { reloading = true; location.reload(); return; }
    show(`<i class="ok">↻</i>${t("New version ready, tap to reload")}`, "done update");
    badge.onclick = () => location.reload();
  });
  navigator.serviceWorker.register(SW, { updateViaCache: "none" }).then(async reg => {
    reg.update().catch(() => { });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => { }); });
    setInterval(() => reg.update().catch(() => { }), 15 * 60000);
    await navigator.serviceWorker.ready;
    if (deck && !window.deckPhone) reg.active?.postMessage({ type: "cache-all" });
  }).catch(e => console.warn("offline cache unavailable", e));
})();
