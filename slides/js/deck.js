/* Sherlock.py deck: navigation, fragments, speaker notes + 30 minute pace, overview, and the data-driven slides.
   Slide content that comes from the dataset and training run lives in js/data.js (written by build_assets.py). */
"use strict";
const D = window.DECK || {};
const TALK_MIN = 30;
const stage = document.getElementById("stage");
const slides = [...stage.querySelectorAll(":scope > section")];
const hooks = {};
window.deckHooks = hooks;
let cur = 0;
const chan = "BroadcastChannel" in window ? new BroadcastChannel("sherlock-deck") : null;
if (location.search.includes("static")) document.documentElement.classList.add("static");

// Phones (touch and a small screen, or ?mobile): swipe/tap navigation and, in portrait, the slide on top with its notes
// below (js/mobile.js). The live demo on a phone is the magnifier field kit (detective.html).
const PHONE = /[?&]mobile\b/.test(location.search) ||
  (matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 820);
document.documentElement.classList.toggle("phone", PHONE);
window.deckPhone = PHONE;
function fit() {
  const portrait = PHONE && innerHeight > innerWidth;
  document.documentElement.classList.toggle("portrait", portrait);
  const s = portrait ? innerWidth / 1920 : Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.top = portrait ? `calc(${540 * s}px + 58px + env(safe-area-inset-top, 0px))` : "";
  stage.style.transform = `scale(${s}) translate(-50%, -50%)`;
  window.deckScale = s;
}
addEventListener("resize", fit); fit();

/* ------------------------------------------------------------ timer: starts on the first move past the title */
let t0 = null;
const elapsedMin = () => t0 ? (Date.now() - t0) / 60000 : 0;
const fmt = m => { const s = Math.max(0, Math.round(m * 60)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const pace = document.getElementById("pace"), clock = document.getElementById("clock");
setInterval(() => {
  const e = elapsedMin();
  pace.style.left = Math.min(100, e / TALK_MIN * 100) + "%";
  const planned = +slides[cur].dataset.min || 0, next = +(slides[cur + 1]?.dataset.min ?? TALK_MIN);
  clock.textContent = `${fmt(e)} / ${TALK_MIN}:00 · slide ${fmt(planned)}-${fmt(next)}`;
  clock.classList.toggle("late", e > next + 0.5);
  chan && chan.postMessage({ t: "tick", e, planned, next });
}, 1000);

/* ------------------------------------------------------------ navigation */
function show(i, back = false) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  if (i > 0 && t0 === null) t0 = Date.now();
  const old = slides[cur].dataset.hook;
  if (old && i !== cur && hooks[old]?.leave) hooks[old].leave();
  slides.forEach((s, k) => { s.classList.toggle("active", k === i); s.classList.toggle("past", k < i); });
  const s = slides[i];
  s.querySelectorAll(".frag").forEach(f => f.classList.toggle("shown", back));
  s.querySelectorAll(".shown-on-last").forEach(f => f.classList.toggle("on", back));
  cur = i;
  history.replaceState(null, "", "#" + (i + 1));
  document.getElementById("progress").style.width = ((i + 1) / slides.length * 100) + "%";
  s.querySelectorAll("[data-count]").forEach(countUp);
  const h = s.dataset.hook;
  if (h && hooks[h]?.enter) hooks[h].enter(back);
  else if (h) addEventListener("hook-ready-" + h, () => slides[cur] === s && hooks[h].enter(back), { once: true });
  sendNotes();
  renderOverview();
}
function next() {
  const s = slides[cur], f = s.querySelector(".frag:not(.shown)");
  if (f) {
    f.classList.add("shown");
    const hk = hooks[s.dataset.hook];
    hk?.frag?.(f);
    if (!s.querySelector(".frag:not(.shown)")) s.querySelectorAll(".shown-on-last").forEach(e => e.classList.add("on"));
    return;
  }
  if (hooks[s.dataset.hook]?.next?.()) return;  // a hook can consume the key (e.g. the twist slide)
  if (cur < slides.length - 1) show(cur + 1);
}
function prev() {
  const s = slides[cur], shown = s.querySelectorAll(".frag.shown");
  if (shown.length) { shown[shown.length - 1].classList.remove("shown"); s.querySelectorAll(".shown-on-last").forEach(e => e.classList.remove("on")); hooks[s.dataset.hook]?.unfrag?.(); return; }
  if (cur > 0) show(cur - 1, true);
}
window.deck = { show, next, prev, get cur() { return cur; }, slides, overview: on => toggleOverview(on) };

function countUp(el) {
  if (document.documentElement.classList.contains("static")) { el.textContent = (+el.dataset.count).toLocaleString("en", { minimumFractionDigits: +(el.dataset.dec || 0), maximumFractionDigits: +(el.dataset.dec || 0) }); return; }
  const to = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0);
  const start = performance.now() + 500, dur = 1500;
  const step = t => {
    const p = Math.min(1, Math.max(0, (t - start) / dur)), e = 1 - Math.pow(1 - p, 3);
    el.textContent = (to * e).toLocaleString("en", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    if (p < 1 && slides[cur].contains(el)) requestAnimationFrame(step); else el.textContent = to.toLocaleString("en", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  };
  requestAnimationFrame(step);
}

/* ------------------------------------------------------------ keys and clicks */
let numBuf = "", numT;
addEventListener("keydown", e => {
  if (e.target.closest?.("input, textarea, select")) return;
  const k = e.key;
  if (document.getElementById("overview").classList.contains("on") && k === "Escape") return toggleOverview(false);
  if (["ArrowRight", "ArrowDown", " ", "PageDown"].includes(k)) { e.preventDefault(); next(); }
  else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(k)) { e.preventDefault(); prev(); }
  else if (k === "Enter" && numBuf) { clearTimeout(numT); show(+numBuf - 1); numBuf = ""; }
  else if (k === "Enter") { e.preventDefault(); next(); }
  else if (k === "Home") show(0);
  else if (k === "End") show(slides.length - 1);
  else if (k === "f" || k === "F") document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  else if (k === "n" || k === "N") openNotes();
  else if (k === "o" || k === "O" || k === "g" || k === "G" || k === "Escape") toggleOverview();
  else if (k === "k" || k === "K") { clock.classList.toggle("on"); pace.classList.toggle("on"); }
  else if (k === "r" || k === "R") { t0 = Date.now(); }
  else if (/^[0-9]$/.test(k)) { numBuf += k; clearTimeout(numT); numT = setTimeout(() => { show(+numBuf - 1); numBuf = ""; }, 900); }
  else hooks[slides[cur].dataset.hook]?.key?.(k, e);
});
addEventListener("click", e => {
  if (PHONE) return;  // js/mobile.js handles taps and swipes
  if (e.target.closest("button, input, label, a, canvas, .chips, .panel, .twist-thumbs, #overview, .seg")) return;
  e.clientX > innerWidth / 3 ? next() : prev();
});
setTimeout(() => document.getElementById("hint").style.opacity = 0, 6000);

/* ------------------------------------------------------------ overview (O) */
const ov = document.getElementById("overview");
function renderOverview() {
  if (!ov.classList.contains("on")) return;
  ov.innerHTML = slides.map((s, k) => `<button data-k="${k}" class="${k === cur ? "cur" : ""}"><b>${String(k + 1).padStart(2, "0")} · ${fmt(+s.dataset.min || 0)}</b>${s.dataset.title || ""}</button>`).join("");
}
function toggleOverview(on = !ov.classList.contains("on")) { ov.classList.toggle("on", on); renderOverview(); }
ov.addEventListener("click", e => { const b = e.target.closest("button"); if (b) { toggleOverview(false); show(+b.dataset.k); } });

/* ------------------------------------------------------------ speaker notes window (N) */
function sendNotes() {
  const s = slides[cur];
  chan && chan.postMessage({ t: "slide", i: cur, n: slides.length, title: s.dataset.title, planned: +s.dataset.min || 0,
    next: +(slides[cur + 1]?.dataset.min ?? TALK_MIN), nextTitle: slides[cur + 1]?.dataset.title || "end",
    note: (s.querySelector("aside.notes") || {}).textContent || "", frags: s.querySelectorAll(".frag").length, shown: s.querySelectorAll(".frag.shown").length });
}
function openNotes() {
  const w = open("", "sherlock-notes", "width=860,height=600");
  if (!w) return;
  w.document.write(`<!doctype html><title>Sherlock.py notes</title><style>
  body{font:24px/1.5 Georgia,serif;background:#12161b;color:#ebdfc4;padding:26px 30px;margin:0}
  #top{display:flex;justify-content:space-between;align-items:baseline;font:16px monospace;color:#c3954a}
  #t{font:700 56px monospace;color:#e2bd78}#t.late{color:#ff8a7a}#bar{height:10px;background:#232a33;border-radius:5px;margin:10px 0 4px;position:relative;overflow:hidden}
  #fill{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#5b84c4,#c4553f,#d8a83c,#5f9b6c)}#want{position:absolute;top:-4px;bottom:-4px;width:3px;background:#62d6e3}
  #title{font:700 30px Georgia,serif;margin-top:14px}#n{margin-top:12px;font-size:25px}#nx{font:16px monospace;color:#9a8f7a;margin-top:16px}
  button{font:600 18px monospace;padding:10px 18px;margin:16px 8px 0 0;border-radius:8px;border:0;background:#c3954a;color:#1b140c;cursor:pointer}</style>
  <div id="top"><span id="s"></span><span id="t">0:00</span><span id="pl"></span></div><div id="bar"><div id="fill"></div><div id="want"></div></div>
  <div id="title"></div><div id="n"></div><div id="nx"></div>
  <p><button onclick="c.postMessage('prev')">back</button><button onclick="c.postMessage('next')">next</button><button onclick="c.postMessage('reset')">reset timer</button></p>
  <script>const c=new BroadcastChannel("sherlock-deck");const $=i=>document.getElementById(i);const f=m=>{const s=Math.max(0,Math.round(m*60));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")};
  c.onmessage=e=>{const d=e.data;if(typeof d!=="object")return;
   if(d.t==="slide"){$("s").textContent="slide "+(d.i+1)+" / "+d.n+(d.frags?"  ·  steps "+d.shown+"/"+d.frags:"");$("title").textContent=d.title;$("n").textContent=d.note;$("pl").textContent="planned "+f(d.planned)+" - "+f(d.next);$("nx").textContent="next: "+d.nextTitle;$("want").style.left=(d.planned/${TALK_MIN}*100)+"%"}
   if(d.t==="tick"){$("t").textContent=f(d.e)+" / ${TALK_MIN}:00";$("t").className=d.e>d.next+0.5?"late":"";$("fill").style.width=Math.min(100,d.e/${TALK_MIN}*100)+"%"}}<\/script>`);
  w.document.close();
  setTimeout(sendNotes, 300);
}
document.addEventListener("langchange", () => { if (typeof sendNotes === "function") sendNotes(); if (ov.classList.contains("on")) { toggleOverview(false); toggleOverview(true); } });
chan && (chan.onmessage = e => e.data === "next" ? next() : e.data === "prev" ? prev() : e.data === "reset" ? (t0 = Date.now()) : 0);

/* ============================================================ data-driven slides */
const CLASSES = D.classes || ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
  "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"];
const COLORS = D.colors || ["#5b84c4", "#c4553f", "#d8a83c", "#5f9b6c", "#e2bd78", "#62d6e3", "#9b7bc4", "#c3954a", "#f2c94c", "#2fb5c8",
  "#b08968", "#7d8fd8", "#d06a8c", "#d9a35a", "#8fbf7a", "#a1785a", "#e07a6a", "#7fe3ee"];
window.SHERLOCK = { CLASSES, COLORS };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// 4. case photo
if (D.casePhoto) $("case-photo").src = D.casePhoto;

// 5. clue board
$("clueboard").innerHTML = CLASSES.map((c, i) => {
  const r = ((i * 37) % 7 - 3) * .9;
  const im = D.clues?.[i] ? `style="background-image:url('${D.clues[i]}')"` : "";
  return `<div class="clue" style="--i:${i};--r:${r}deg"><span class="pin"></span><span class="id">${i}</span><div class="im" ${im}></div><p>${c}</p></div>`;
}).join("");

// 9. coco grid
const COCO = new Set(D.coco || [0, 5, 6, 10]);
$("coco-n").textContent = COCO.size;
$("cocogrid").innerHTML = CLASSES.map((c, i) => `<div class="cg ${COCO.has(i) ? "yes" : "no"}" style="--i:${i}">${c}</div>`).join("");

// 11. pipeline stats
if (D.pipeStats) $("pipe-stats").innerHTML = D.pipeStats.map(s => `<div><b>${esc(s.v)}</b>${esc(s.l)}</div>`).join("");
if (D.pipeNodes) document.querySelectorAll(".node p[data-k]").forEach(p => { if (D.pipeNodes[p.dataset.k]) p.textContent = D.pipeNodes[p.dataset.k]; });
hooks.pipe = {
  enter(back) { const s = slides[cur]; s.querySelector(".pipeline").classList.toggle("all", back); s.querySelectorAll(".wires path").forEach(p => p.classList.toggle("on", back)); },
  frag(f) {
    const n = +f.dataset.n, s = slides[cur];
    if (n > 1) s.querySelectorAll(".wires path")[n - 2]?.classList.add("on");
    if (n === 4) s.querySelector(".pipeline").classList.add("all");
  },
  unfrag() { const s = slides[cur], k = s.querySelectorAll(".node.shown").length; s.querySelectorAll(".wires path").forEach((p, j) => p.classList.toggle("on", j < k - 1)); s.querySelector(".pipeline").classList.toggle("all", k >= 4); },
};

// 12. layout prompt
if (D.layout) {
  const L = D.layout;
  $("layout-img").src = L.img;
  const svg = $("layout-svg");
  svg.setAttribute("viewBox", `0 0 ${L.w} ${L.h}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.innerHTML = L.plan.map(([x0, y0, x1, y1], i) => `<rect class="plan" style="--i:${i}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`).join("") +
    L.labels.map(([x0, y0, x1, y1, c], i) => `<rect class="lab" style="--i:${i}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/><text style="--i:${i}" x="${x0 + 6}" y="${y0 + 26}">${CLASSES[c]}</text>`).join("");
  $("layout-json").innerHTML = esc(L.json).replace(/(&quot;[a-z_]+&quot;)(:)/g, '<span class="key">$1</span>$2').replace(/(: ?)(&quot;.*?&quot;)/g, '$1<span class="str">$2</span>').replace(/(-?\d+)(?=[,\]])/g, '<span class="num">$1</span>');
}

// 13. scenes
if (D.scenes) $("scenes").innerHTML = D.scenes.map((s, i) => `<div class="scene" style="--i:${i}"><img src="${s.img}" alt="${esc(s.label)}"><div class="lbl"><b>${esc(s.label)}</b><span>${s.count.toLocaleString("en")} images</span></div></div>`).join("");

// 14. negatives
if (D.negs) $("negs").innerHTML = D.negs.slice(0, 4).map((n, i) => `<div class="neg" style="--r:${i % 2 ? -4 : 4}deg"><img class="photo" style="--r:${i % 2 ? 1.5 : -1.5}deg" src="${n}" alt="hard negative"></div>`).join("");
if (D.negPct) $("neg-pct").textContent = D.negPct + "%";

// 15. verdicts
if (D.verdicts) $("verdicts").innerHTML = D.verdicts.map(v => `<div class="verdict-card"><img src="${v.img}" alt=""><span class="v ${v.yes ? "y" : "n"}">${v.yes ? "YES" : "NO"}</span><p>${esc(v.q)}</p></div>`).join("");
if (D.labstats) $("labstats").innerHTML = D.labstats;

// 16. dataset
if (D.dataset) {
  const ds = D.dataset;
  $("dsstats").innerHTML = [[ds.images, "images"], [ds.boxes, "labelled boxes"], [`${ds.train} / ${ds.val} / ${ds.test}`, "train / val / test"], [ds.negatives, "hard negatives"]]
    .map(([v, l], i) => `<div class="card a" style="--d:${.3 + i * .15}"><b ${typeof v === "number" ? `data-count="${v}"` : ""}>${typeof v === "number" ? v.toLocaleString("en") : v}</b><span>${l}</span></div>`).join("");
  const max = Math.max(...ds.perClass), H = 700, rowH = H / CLASSES.length;
  $("dist").innerHTML = CLASSES.map((c, i) => {
    const w = ds.perClass[i] / max * 780, y = i * rowH;
    return `<text x="250" y="${y + rowH * .68}" text-anchor="end">${c}</text><rect class="bar" style="--i:${i}" x="265" y="${y + 6}" width="${w}" height="${rowH - 12}" rx="4" fill="${COLORS[i]}"/>` +
      `<text x="${275 + w}" y="${y + rowH * .68}" style="fill:#bfb299">${ds.perClass[i].toLocaleString("en")}</text>`;
  }).join("");
}

// 17. training
if (D.training) {
  const T = D.training;
  $("train-code").innerHTML = T.code;
  $("train-meta").textContent = T.meta || "";
  $("metrics").innerHTML = [["mAP50", T.map50], ["mAP50-95", T.map], ["precision", T.p], ["recall", T.r]]
    .map(([l, v], i) => `<div class="metric a" style="--d:${1 + i * .15}"><b data-count="${v}" data-dec="3">${v.toFixed(3)}</b><span>${l}</span></div>`).join("");
  const C = T.curve, W = 900, H = 560, L = 80, B = 60, R = 30, TP = 30, n = C.epochs.length;
  const X = i => L + (i / (n - 1)) * (W - L - R), Y = v => H - B - v * (H - B - TP);
  const path = arr => arr.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("");
  let g = "";
  for (let v = 0; v <= 1.001; v += .2) g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 12}" y="${Y(v) + 6}" text-anchor="end">${v.toFixed(1)}</text>`;
  g += `<line class="ax" x1="${L}" x2="${L}" y1="${TP}" y2="${H - B}"/><line class="ax" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`;
  g += `<text x="${(L + W) / 2}" y="${H - 14}" text-anchor="middle">epoch (${n})</text>`;
  g += `<path class="ln a1" pathLength="1" d="${path(C.map50)}"/><path class="ln a2" pathLength="1" d="${path(C.map)}"/>`;
  g += `<text x="${W - R - 8}" y="${Y(C.map50[n - 1]) - 14}" text-anchor="end" style="fill:var(--redink)">mAP50</text><text x="${W - R - 8}" y="${Y(C.map[n - 1]) + 30}" text-anchor="end" style="fill:var(--g-blue)">mAP50-95</text>`;
  $("curve").innerHTML = g;
  // 18. per class
  const ap = T.perClass, PH = 720, rh = PH / CLASSES.length;
  const order = CLASSES.map((c, i) => i).sort((a, b) => ap[b] - ap[a]);
  $("perclass").innerHTML = order.map((ci, k) => {
    const w = ap[ci] * 560, y = k * rh;
    return `<text x="230" y="${y + rh * .7}" text-anchor="end">${CLASSES[ci]}</text><rect class="bar" style="--i:${k}" x="245" y="${y + 5}" width="${w}" height="${rh - 10}" rx="3" fill="${ap[ci] < .6 ? "var(--redink)" : COLORS[ci]}"/>` +
      `<text x="${255 + w}" y="${y + rh * .7}">${ap[ci].toFixed(2)}</text>`;
  }).join("");
  if (T.cm) $("cm").src = T.cm;
  if (D.onnx) $("onnx-size").textContent = `${D.onnx.size_mb} MB · opset ${D.onnx.opset}`;
}

// 23. measured speed from the live demo on this machine
try {
  const m = JSON.parse(localStorage.getItem("sherlock-speed") || "null");
  if (m) { const put = () => $("measured").textContent = t("({ms} ms per frame on {dev} here)", { ms: m.ms.toFixed(1), dev: m.dev }); put(); document.addEventListener("langchange", put); }
} catch (e) { }

// 26. QR codes
const LINKS = D.links || {};
for (const [k, id] of [["docs", "qr-docs"], ["repo", "qr-repo"], ["profile", "qr-profile"], ["github", "qr-github"], ["kit", "qr-kit"], ["kit", "qr-kit2"]]) {
  const a = $(id); if (!a) continue;
  if (LINKS[k]) a.href = LINKS[k];
  if (D.qr?.[k]) a.querySelector(".code-qr").innerHTML = D.qr[k];
}

/* clues hook: nothing to do but keeps the board re-dealing when you come back */
hooks.clues = { enter() { } };
hooks.coco = { enter() { } };

const first = Math.max(0, (parseInt(location.hash.slice(1)) || 1) - 1);
// a phone opening the demo directly (link or QR) goes to the field kit; ?deck keeps the slides
if (PHONE && slides[first]?.dataset.hook === "live" && !/[?&]deck\b/.test(location.search)) location.replace("detective.html");
else show(first);
