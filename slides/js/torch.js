/* Detective torch for the stage (L), the iris origin for night slides, typed chapter numbers and walking footprints. */
"use strict";
(() => {
  const html = document.documentElement;
  // typewriter: wrap each letter of the chapter numbers
  document.querySelectorAll(".chapter .chno").forEach(el => {
    el.innerHTML = [...el.textContent].map((c, i) => `<span class="ch" style="--i:${i}">${c === " " ? "&nbsp;" : c}</span>`).join("");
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
  const progress = document.getElementById("progress");
  let last = window.deck?.cur ?? 0;
  setInterval(() => {
    const cur = window.deck?.cur ?? 0;
    if (cur === last) return;
    const old = window.deck.slides[last];
    if (old && window.deck.slides[cur].classList.contains("night")) {
      old.classList.add("leaving");
      setTimeout(() => old.classList.remove("leaving"), 1000);
    }
    last = cur;
    progress.classList.remove("walk"); void progress.offsetWidth; progress.classList.add("walk");
  }, 50);
})();
