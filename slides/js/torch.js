/* Detective torch for the stage (L), the iris origin for night slides, typed chapter numbers and walking footprints. */
"use strict";
(() => {
  const html = document.documentElement;
  // typewriter: wrap each letter of the chapter numbers
  const typeChapters = () => document.querySelectorAll(".chapter .chno").forEach(el => {
    el.dataset.en ??= el.textContent;
    el.innerHTML = [...(window.t ? t(el.dataset.en) : el.dataset.en)].map((c, i) => `<span class="ch" style="--i:${i}">${c === " " ? "&nbsp;" : c}</span>`).join("");
  });
  typeChapters();
  document.addEventListener("langchange", typeChapters);
  // rain on every night slide, a lightning layer, and footprints on the title slide
  if (!html.classList.contains("static")) {
    document.querySelectorAll(".slide.night").forEach(sl => {
      sl.insertAdjacentHTML("afterbegin", '<div class="rain"></div>');
      sl.insertAdjacentHTML("beforeend", '<div class="bolt"></div>');
    });
    const t = document.querySelector(".slide.title");
    if (t) t.insertAdjacentHTML("afterbegin", '<div class="afoot">' +
      Array.from({ length: 16 }, (_, i) => `<i style="--i:${i};left:${150 + i * 105}px"></i>`).join("") + "</div>");
    // lightning now and then, never on the live demo or the plot twist (they need a clean picture)
    const strike = () => {
      const s = window.deck?.slides[window.deck.cur];
      const b = s?.querySelector(":scope > .bolt");
      if (b && !s.matches(".live, .twist") && !html.classList.contains("calm")) { b.classList.remove("go"); void b.offsetWidth; b.classList.add("go"); }
      setTimeout(strike, 14000 + Math.random() * 16000);
    };
    setTimeout(strike, 6000);
  }
  // the moment a slide becomes active, keep the previous one visible under the iris and let the footprints walk
  const progress = document.getElementById("progress");
  const slides = [...document.querySelectorAll(".slide")];
  let last = slides.findIndex(x => x.classList.contains("active"));
  new MutationObserver(() => {
    const cur = slides.findIndex(x => x.classList.contains("active"));
    if (cur < 0 || cur === last) return;
    const old = slides[last];
    last = cur;
    if (old) {
      old.classList.add("leaving");
      old.classList.add("under");  // stays solid under the next slide while it comes in
      clearTimeout(old.leaveT);
      old.leaveT = setTimeout(() => old.classList.remove("leaving", "under"), 1100);
    }
    progress?.classList.remove("walk"); void progress.offsetWidth; progress?.classList.add("walk");
  }).observe(document.getElementById("stage"), { subtree: true, attributes: true, attributeFilter: ["class"] });
  // W: weather on and off (rain and lightning), remembered for next time
  // weather is off unless you ask for it (W, or ?weather), so nothing moves on a still slide by default
  if (/[?&]iris\b/.test(location.search)) html.classList.add("iris");
  const on = /[?&]weather\b/.test(location.search) || (!/[?&]calm\b/.test(location.search) && localStorage.getItem("sherlock-weather") === "1");
  if (!on) html.classList.add("calm");
  addEventListener("keydown", e => {
    if (e.key.toLowerCase() !== "w" || e.metaKey || e.ctrlKey || e.target.closest?.("input")) return;
    localStorage.setItem("sherlock-weather", html.classList.toggle("calm") ? "0" : "1");
  });
  if (window.deckPhone) return;

  // torch
  const torch = Object.assign(document.createElement("div"), { id: "torch" });
  document.body.appendChild(torch);
  let r = 220;
  addEventListener("mousemove", e => { torch.style.setProperty("--tx", e.clientX + "px"); torch.style.setProperty("--ty", e.clientY + "px"); });
  addEventListener("keydown", e => {
    if (e.key.toLowerCase() !== "l" || e.metaKey || e.ctrlKey || e.target.closest?.("input")) return;
    torch.classList.toggle("on");
  });
  addEventListener("wheel", e => {
    if (!torch.classList.contains("on")) return;
    r = Math.max(90, Math.min(600, r - e.deltaY * .4));
    torch.style.setProperty("--tr", r + "px");
  }, { passive: true });

  // the iris opens where you last clicked on the stage; keep the old slide visible underneath while it opens
  const stage = document.getElementById("stage");
  addEventListener("pointerdown", e => {
    const b = stage.getBoundingClientRect();
    stage.style.setProperty("--ix", ((e.clientX - b.left) / b.width * 100).toFixed(1) + "%");
    stage.style.setProperty("--iy", ((e.clientY - b.top) / b.height * 100).toFixed(1) + "%");
  });
  addEventListener("keydown", () => { stage.style.setProperty("--ix", "50%"); stage.style.setProperty("--iy", "50%"); }, { capture: true });
})();
