/* Sherlock.py deck on a phone: swipe or tap to move, a nav bar, and in portrait the slide on top with its story below.
   Only runs when deck.js decided this is a phone (touch and a small screen, or ?mobile). */
"use strict";
(() => {
  if (!window.deckPhone) return;
  const { slides } = window.deck;
  const html = document.documentElement;
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

  // top line (portrait) and bottom bar
  document.body.insertAdjacentHTML("beforeend", `
    <div id="mtop"><span class="brand">Sherlock<b>.py</b></span><span id="mcount"></span></div>
    <div id="mpanel"><p class="mkicker" id="mkicker"></p><h2 id="mtitle"></h2><p id="mnote"></p>
      <a id="mkit" class="mkit" href="detective.html">${icon('<circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/>')} Play detective on this phone</a></div>
    <nav id="mnav">
      <button id="mprev" aria-label="Previous">${icon('<path d="M15 5l-7 7 7 7"/>')}</button>
      <button id="mover" aria-label="All slides">${icon('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>')}</button>
      <a id="mkit2" href="detective.html" aria-label="Field kit">${icon('<circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/>')}</a>
      <button id="mfull" aria-label="Fullscreen">${icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}</button>
      <button id="mnext" aria-label="Next">${icon('<path d="M9 5l7 7-7 7"/>')}</button>
    </nav>
    <a id="mlive" class="mkit floating" href="detective.html">${icon('<circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/>')} Play detective</a>`);
  const $ = id => document.getElementById(id);

  $("mprev").onclick = () => { window.deck.prev(); wake(); };
  $("mnext").onclick = () => { window.deck.next(); wake(); };
  $("mover").onclick = () => window.deck.overview();
  $("mfull").onclick = () => {
    const el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el).then?.(() => screen.orientation?.lock?.("landscape").catch(() => { })).catch(() => { });
  };

  // the story under the slide in portrait: title, chapter and the speaker notes without their timing
  let shown = -1;
  function update() {
    const i = window.deck.cur, s = slides[i];
    if (i === shown) return;
    shown = i;
    $("mcount").textContent = `${i + 1} / ${slides.length}`;
    $("mtitle").textContent = s.dataset.title || "";
    const chapter = [...slides].slice(0, i + 1).reverse().find(x => x.classList.contains("chapter"));
    $("mkicker").textContent = chapter ? (chapter.dataset.title || "") : "Sherlock.py";
    $("mnote").textContent = ((s.querySelector("aside.notes") || {}).textContent || "").replace(/\s*\(\d+:\d\d\s*-\s*\d+:\d\d\)\s*$/, "").trim();
    const live = s.dataset.hook === "live";
    html.classList.toggle("on-live", live);
    $("mpanel").scrollTop = 0;
  }
  setInterval(update, 200); update();
  document.addEventListener("langchange", () => { shown = -1; update(); });

  // landscape: the bar hides after a few seconds, a tap in the middle brings it back
  let hideT = 0;
  function wake() {
    html.classList.add("mnav-on");
    clearTimeout(hideT);
    hideT = setTimeout(() => html.classList.remove("mnav-on"), 3500);
  }
  wake();

  // swipe left/right anywhere on the slide, tap the left or right edge
  const skip = t => t.closest("button, a, input, label, select, #overview, #mnav, #mpanel, .chips, .seg");
  const noTap = t => t.closest("canvas, .panel, .twist-thumbs");  // the demo canvases have their own taps
  let x0 = 0, y0 = 0, t0 = 0, from = null;
  addEventListener("touchstart", e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); from = e.target; }, { passive: true });
  addEventListener("touchend", e => {
    if (!from || skip(from) || document.getElementById("overview").classList.contains("on")) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4 && Date.now() - t0 < 800) {
      dx < 0 ? window.deck.next() : window.deck.prev();
      return;
    }
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && !noTap(from)) {  // a tap
      const r = document.getElementById("stage").getBoundingClientRect();
      if (t.clientY < r.top || t.clientY > r.bottom) return;
      const f = (t.clientX - r.left) / r.width;
      if (f > 0.7) window.deck.next(); else if (f < 0.3) window.deck.prev(); else wake();
    }
  });
})();
