/* Sherlock.py field kit: a magnifying-glass detective game for phones (works on laptops too).
   The scene is dark at the corners and the dark creeps in until you find the next clue; detections only show under
   the lens. Same model and @ultralytics/yolo package as the slides, all on the device (WebGPU, or wasm on CPU).
   URL options: ?mode=lens|torch|full&goal=3&zoom=2.5&dusk=10&src=photos&device=cpu, saved settings live in localStorage. */
import { YOLO } from "../vendor/yolo/dist/index.js";

const D = window.DECK || {};
const CLASSES = D.classes || ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
  "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"];
const COLORS = D.colors || ["#5b84c4", "#c4553f", "#d8a83c", "#5f9b6c", "#e2bd78", "#62d6e3", "#9b7bc4", "#c3954a", "#f2c94c", "#2fb5c8",
  "#b08968", "#7d8fd8", "#d06a8c", "#d9a35a", "#8fbf7a", "#a1785a", "#e07a6a", "#7fe3ee"];
const MODEL_URL = D.models?.sherlock || "models/sherlock-yolo26n.onnx";
const PHOTOS = D.demo?.evidence?.length ? D.demo.evidence : [];
const QUOTES = ["Elementary!", "You see, but you do not observe.", "The game is afoot.", "There is nothing more deceptive than an obvious fact.",
  "Data! Data! Data! I can't make bricks without clay.", "It is a capital mistake to theorize before one has data."];

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const canvas = $("view"), ctx = canvas.getContext("2d");
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ------------------------------------------------------------------ settings */
const DEFAULTS = { mode: "lens", lens: 0.42, zoom: 2, gloom: 0.85, dusk: 14, conf: 0.45, goal: 5, timer: 120, camera: "environment",
  labels: true, buzz: true, sound: true, noir: false };
const KEY = "sherlock-field-kit";
let S = { ...DEFAULTS };
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { /* fresh start */ }
for (const k in DEFAULTS) if (Q.has(k)) {  // URL wins, handy for a QR code on the slides
  const v = Q.get(k), d = DEFAULTS[k];
  S[k] = typeof d === "number" ? (+v || d) : typeof d === "boolean" ? !["0", "false", "off"].includes(v) : v;
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode */ } };

/* ------------------------------------------------------------------ model (WebGPU when there is a real GPU) */
let device = "cpu", model = null, lastMs = 0, boxes = [], running = false;
const say = s => { $("status").textContent = s ? t(s) : ""; };
async function pickDevice() {
  const forced = Q.get("device");
  if (forced === "cpu" || forced === "webgpu") return forced;
  try {
    const a = navigator.gpu && await navigator.gpu.requestAdapter();
    if (!a) return "cpu";
    const soft = a.isFallbackAdapter || a.info?.isFallbackAdapter || /swiftshader/i.test(a.info?.architecture || "");
    return soft ? "cpu" : "webgpu";
  } catch { return "cpu"; }
}
// loading, with honest progress: we fetch the runtime and the model ourselves (byte by byte), then hand the model bytes to
// YOLO.load; the runtime files are then already in the browser cache. A first practice look compiles the GPU shaders.
const ORT = new URL("../vendor/ort/", import.meta.url).href, YW = new URL("../vendor/yolo/pkg/ultralytics_inference_web_bg.wasm", import.meta.url).href;
const RUNTIME = {
  cpu: ["ort.wasm.min.js", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"],
  webgpu: ["ort.webgpu.min.js", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"],
};
const loading = { step: 0, done: 0, total: 0, ready: false, failed: false };
const mb = n => (n / 1048576).toFixed(1);
function showLoad(step, text, detail) {
  loading.step = step;
  document.querySelectorAll("#load li").forEach((li, i) => li.className = i < step ? "done" : i === step ? "now" : "");
  const pct = loading.ready ? 100 : Math.round(step === 1 && loading.total ? 10 + 75 * loading.done / loading.total : [3, 10, 88, 100][step]);
  $("load-bar").style.width = pct + "%";
  $("load-pct").textContent = pct + "%";
  if (text) { loading.text = text; $("load-step").textContent = t(text); }
  if (detail !== undefined) { loading.detail = detail; $("load-detail").textContent = typeof detail === "function" ? detail() : t(detail); }
  $("load").classList.toggle("ok", loading.ready);
  if (running && !loading.ready && !loading.failed) say(`🔍 ${t(step < 2 ? "Loading the detective" : "Warming up")}… ${pct}%`);
}
async function fetchAll(urls, onBytes) {
  const res = await Promise.all(urls.map(u => fetch(u).then(r => { if (!r.ok) throw new Error(`${u.split("/").pop()}: HTTP ${r.status}`); return r; })));
  loading.total = res.reduce((n, r) => n + (+r.headers.get("content-length") || 0), 0);
  return Promise.all(res.map(async r => {
    if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); onBytes(b.length); return b; }
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(value.length); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }));
}
const modelReady = (async () => {
  showLoad(0, "Looking for a GPU on this device…", "");
  device = await pickDevice();
  const files = [MODEL_URL, YW, ...RUNTIME[device].map(f => ORT + f)];
  showLoad(1, device === "webgpu" ? "GPU found. Packing the magnifier…" : "No GPU here, the CPU will do. Packing the magnifier…", "");
  const [bytes] = await fetchAll(files, n => {
    loading.done += n;
    showLoad(1, undefined, () => t("{a} of {b} MB · first visit only", { a: mb(loading.done), b: mb(loading.total) }));
  });
  showLoad(2, device === "webgpu" ? "Warming up the GPU (compiling shaders)…" : "Warming up the detective…", "");
  try { model = await YOLO.load(bytes, { device, ortBaseUrl: ORT }); }
  catch (e) {
    if (device !== "webgpu") throw e;
    device = "cpu";  // some phone GPUs refuse a shader, CPU still works
    showLoad(2, "The GPU said no, switching to the CPU…", "");
    model = await YOLO.load(bytes, { device, ortBaseUrl: ORT });
  }
  try {  // one practice look so the first real one is quick
    const c = document.createElement("canvas"); c.width = c.height = 320; c.getContext("2d").fillRect(0, 0, 320, 320);
    const t0 = performance.now(); await model.predict(c, { conf: 0.9 }); lastMs = performance.now() - t0;
  } catch { /* the real loop will report problems */ }
  loading.ready = true;
  showLoad(3, "The detective is ready.", () => t("{dev} · {n} clues known · everything stays on this device", { dev: device === "webgpu" ? "WebGPU" : "CPU (wasm)", n: CLASSES.length }));
  if (running) say("");
  showDevice();
  return model;
})();
modelReady.catch(e => {
  console.error(e); loading.failed = true;
  const why = location.protocol === "file:" ? "Open this page over http." : navigator.onLine ? (e.message || String(e)) : "You are offline and this device has not saved the kit yet.";
  $("load").classList.add("bad"); $("load-step").textContent = "The detective could not load the model."; $("load-detail").textContent = why;
  say(t("The detective could not load the model.") + " " + t(why));
});
const showDevice = () => { $("device").textContent = `model ${MODEL_URL.split("/").pop()} · ${device === "webgpu" ? "WebGPU" : "CPU (wasm)"}${lastMs ? ` · ${t("{ms} ms per look", { ms: lastMs.toFixed(0) })}` : ""}`; };

/* ------------------------------------------------------------------ sources: camera or the evidence photos */
const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, autoplay: true });
video.setAttribute("playsinline", "");
let src = null, stream = null, photo = null, photoIdx = 0, photoSeen = -1;
const stopCam = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
async function openCam() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(t(isSecureContext ? "This browser cannot open the camera." : "The camera needs an https link (or localhost)."));
  stopCam();
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: S.camera }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  video.srcObject = stream;
  await video.play();
  src = "cam"; boxes = [];
  $("next-photo").hidden = true;
}
const bitmaps = {};
const loadImg = url => bitmaps[url] ??= fetch(url).then(r => r.blob()).then(b => createImageBitmap(b));
async function openPhoto(i) {
  if (!PHOTOS.length) throw new Error(t("No evidence photos in this build."));
  stopCam();
  photoIdx = (i + PHOTOS.length) % PHOTOS.length;
  photo = await loadImg(PHOTOS[photoIdx]);
  src = "photos"; boxes = []; photoSeen = -1;
  $("next-photo").hidden = false;
  loadImg(PHOTOS[(photoIdx + 1) % PHOTOS.length]);  // warm the next one
}
const frame = () => src === "cam" ? video : photo;
const frameSize = () => src === "cam" ? [video.videoWidth, video.videoHeight] : photo ? [photo.width, photo.height] : [0, 0];

/* ------------------------------------------------------------------ detection loop */
const grab = document.createElement("canvas"), gctx = grab.getContext("2d");
async function detectLoop() {
  await modelReady.catch(() => null);
  while (running) {
    const [fw, fh] = frameSize();
    if (!model || !fw || (src === "photos" && photoSeen === photoIdx)) { await sleep(120); continue; }
    const t0 = performance.now(), seen = photoIdx, was = src;
    let inp = frame(), back = 1;
    if (src === "cam") {  // a smaller copy keeps phones fast; boxes are scaled back to the video size
      const s = Math.min(1, 960 / Math.max(fw, fh));
      grab.width = Math.round(fw * s); grab.height = Math.round(fh * s);
      gctx.drawImage(video, 0, 0, grab.width, grab.height);
      inp = grab; back = 1 / s;
    }
    try {
      const r = await model.predict(inp, { conf: 0.25 });
      if (src !== was || (src === "photos" && seen !== photoIdx)) continue;  // the source changed while we looked
      boxes = r.boxes.map(b => ({ cls: b.cls, name: b.name || CLASSES[b.cls], conf: b.conf, x1: b.x1 * back, y1: b.y1 * back, x2: b.x2 * back, y2: b.y2 * back }));
      if (src === "photos") photoSeen = seen;
      lastMs = performance.now() - t0; showDevice();
      say("");
    } catch (e) { console.error(e); say(t("The magnifier fogged up:") + " " + (e.message || e)); await sleep(1000); }
    await sleep(src === "cam" ? 15 : 100);
  }
}

/* ------------------------------------------------------------------ the lens */
let W = 0, H = 0, dpr = 1;
const lens = { x: 0, y: 0, tx: 0, ty: 0, placed: false };
const lensR = () => Math.min(W, H) * S.lens / 2;
function resize() {
  dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (w === W && h === H) return;
  canvas.width = W = w; canvas.height = H = h;
  if (!lens.placed) { lens.x = lens.tx = W / 2; lens.y = lens.ty = H * 0.46; }
}
let lastTap = 0, lastTapX = 0, lastTapY = 0, hinting = false;
canvas.addEventListener("pointerdown", e => {
  const now = performance.now(), x = e.clientX * dpr, y = e.clientY * dpr;
  if (now - lastTap < 320 && Math.hypot(x - lastTapX, y - lastTapY) < 60 * dpr) { lastTap = 0; hinting = true; holmesHint(); return; }
  hinting = false;
  lastTap = now; lastTapX = x; lastTapY = y;
  moveLens(e);
});
canvas.addEventListener("pointermove", e => { if (!hinting && (e.pointerType === "mouse" || e.buttons)) moveLens(e); });
canvas.addEventListener("pointerup", () => { hinting = false; });
function moveLens(e) {
  // a finger hides what is under it, so the glass sits a little above the touch point
  const lift = e.pointerType === "touch" ? lensR() * 0.75 : 0;
  lens.tx = e.clientX * dpr; lens.ty = Math.max(lensR() * 0.4, e.clientY * dpr - lift); lens.placed = true;
}

/* ------------------------------------------------------------------ casebook, stamps, sound */
const found = new Map();
let lastFind = performance.now(), closedShown = false, startT = performance.now();
let audio = null;
function chime(notes = [659, 988]) {
  if (!S.sound) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime;
    notes.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), at = t + i * 0.09;
      o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.16, at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, at + 0.45);
      o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.5);
    });
  } catch { /* no audio, no problem */ }
}
let toastT = 0;
function toast(t, ms = 2400) {
  const el = $("toast"); el.textContent = window.t(t); el.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), ms);
}
function stamp(title, sub) {
  const el = $("stamp");
  el.innerHTML = `${t(title)}<small>${t(sub)}</small>`;
  el.classList.remove("on"); void el.offsetWidth; el.classList.add("on");
}
function snapshot(b) {
  const c = document.createElement("canvas"), s = 72;
  c.width = c.height = s;
  const w = b.x2 - b.x1, h = b.y2 - b.y1, side = Math.max(w, h) * 1.15, cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
  c.getContext("2d").drawImage(frame(), cx - side / 2, cy - side / 2, side, side, 0, 0, s, s);
  return c.toDataURL("image/jpeg", 0.8);
}
const clueChip = (cls, f) => `<span class="clue" style="--c:${COLORS[cls % COLORS.length]}"><img src="${f.thumb}" alt="">${CLASSES[cls]}</span>`;
function renderCasebook() {
  $("found-n").textContent = found.size; $("goal-n").textContent = Math.min(S.goal, CLASSES.length);
  $("clues").innerHTML = [...found].reverse().map(([c, f]) => clueChip(c, f)).join("");
}
function discover(b, sx, sy) {
  found.set(b.cls, { conf: b.conf, thumb: snapshot(b), t: performance.now() });
  if (sx !== undefined) ripples.push({ x: sx, y: sy, t: performance.now() });
  lastFind = performance.now();
  stamp("Clue found", `${b.name} · ${(b.conf * 100).toFixed(0)}%`);
  if (S.buzz) navigator.vibrate?.([40, 40, 90]);
  chime();
  renderCasebook();
  pipFound(b);
  clockBonus(sx, sy);
  if (!closedShown && found.size >= Math.min(S.goal, CLASSES.length)) { closedShown = true; setTimeout(closeCase, 1400); }
}
function closeCase(lost = false) {
  const secs = Math.round((performance.now() - startT) / 1000);
  clockStop();
  $("closed").classList.toggle("lost", lost);
  closedLost = lost;
  closedTitles();
  $("closed-text").textContent = t(found.size > 1 ? "{n} clues in {time}. The thief never stood a chance against a 2.5 million parameter detective." : "{n} clue in {time}. The thief never stood a chance against a 2.5 million parameter detective.",
    { n: found.size, time: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` }) + (S.timer && !lost ? " " + t("Solved with {time} left.", { time: mmss(tLeft) }) : "");
  if (lost) $("closed-text").textContent = t(found.size === 1 ? "{n} clue found. So close: one more look next time." : "{n} clues found. So close: one more look next time.", { n: found.size });
  $("closed-clues").innerHTML = [...found].map(([c, f]) => clueChip(c, f)).join("");
  const lines = window.Holmes ? Holmes.deduce([...found.keys()].map(c => ({ name: CLASSES[c] }))).slice(0, 2) : [];
  $("closed-deduce").innerHTML = lines.length ? `<b>${t("Holmes deduces")}</b>${lines.map(t => `<span>${t}</span>`).join(" ")}` : "";
  $("closed").classList.add("on");
  const rain = $("rain"); rain.innerHTML = "";
  const words = (lost ? ["Time's up", "Escaped", "Next time", "So close", "Tick tock"] : ["Clue", "Found", "Solved", "Evidence", "Elementary", "Case closed"]).map(w => t(w));
  for (let i = 0; i < 22; i++) {
    const w = document.createElement("span");
    w.textContent = words[i % words.length];
    w.style.cssText = `left:${Math.random() * 92}%;--r:${(Math.random() * 50 - 25).toFixed(0)}deg;animation-delay:${(Math.random() * 1.4).toFixed(2)}s;font-size:${(12 + Math.random() * 10).toFixed(0)}px`;
    rain.appendChild(w);
  }
  if (S.buzz) navigator.vibrate?.(lost ? [300, 100, 300] : [60, 60, 60, 60, 200]);
  chime(lost ? [392, 330, 262, 196] : [523, 659, 784, 1047]);
}
let closedLost = false;
function closedTitles() {
  $("closed-stamp").textContent = t(closedLost ? "Time's up" : "Case Closed");
  $("closed-title").textContent = t(closedLost ? "The thief got away." : "Elementary.");
}

/* ------------------------------------------------------------------ the clock: 2 minutes, every clue adds 15 seconds
   It runs only while you can play (the model is ready, no sheet is open, the tab is visible). The last ten seconds tick,
   shake and pulse red; a found clue sends a golden "+15s" flying into the clock. */
const BONUS = 15000;
let tLeft = S.timer * 1000, tPrev = 0, tOn = false, timeUp = false, lastSec = -1, hurried = false;
const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
function clockDraw() {
  const el = $("clock");
  el.hidden = !S.timer;
  if (!S.timer) return;
  $("clock-t").textContent = timeUp ? "0:00" : mmss(tLeft);
  el.style.setProperty("--f", Math.max(0, Math.min(1, tLeft / (S.timer * 1000))).toFixed(3));
  const panic = !timeUp && tOn && tLeft <= 10000;
  el.classList.toggle("panic", panic);
  document.documentElement.classList.toggle("panic", panic);
  el.classList.toggle("done", timeUp);
}
function clockReset() { tLeft = S.timer * 1000; timeUp = false; hurried = false; lastSec = -1; clockDraw(); }
function clockStop() { tOn = false; clockDraw(); }
setInterval(() => {
  const now = performance.now(), dt = tPrev ? now - tPrev : 0;
  tPrev = now;
  const can = S.timer > 0 && !timeUp && running && loading.ready && !closedShown && !document.hidden &&
    !["intro", "closed", "settings"].some(id => $(id).classList.contains("on"));
  tOn = can;
  if (!can) { clockDraw(); return; }
  tLeft -= dt;
  const sec = Math.ceil(tLeft / 1000);
  if (tLeft <= 10000 && sec !== lastSec && sec > 0) {  // tick tock
    lastSec = sec;
    chime([sec <= 3 ? 1320 : 990]);
    if (S.buzz) navigator.vibrate?.(sec <= 3 ? 60 : 20);
    if (!hurried) { hurried = true; pipSay("Hurry! Ten seconds!", 2400); pipMood("shock", 900); }
  }
  if (tLeft <= 0) {
    tLeft = 0; timeUp = true; closedShown = true; clockDraw();
    pip.classList.remove("sleep"); pipSay("The thief got away… but I smelled where they went. Again?", 4000);
    stamp("Time's up", "the thief got away");
    if (S.buzz) navigator.vibrate?.([200, 80, 200]);
    setTimeout(() => closeCase(true), 1300);
    return;
  }
  clockDraw();
}, 100);
function clockBonus(sx, sy) {
  if (!S.timer || timeUp || closedShown) return;
  tLeft += BONUS; lastSec = -1; if (tLeft > 10000) hurried = false;
  const to = $("clock").getBoundingClientRect(), fly = document.createElement("div");
  fly.className = "bonus"; fly.textContent = "+15s";
  document.body.appendChild(fly);
  const x0 = sx !== undefined ? sx / dpr : innerWidth / 2, y0 = sy !== undefined ? sy / dpr : innerHeight / 2;
  const x1 = to.left + to.width / 2, y1 = to.top + to.height / 2;
  fly.animate([
    { transform: `translate(${x0}px, ${y0}px) translate(-50%, -50%) scale(.6)`, opacity: 0 },
    { transform: `translate(${x0}px, ${y0 - 40}px) translate(-50%, -50%) scale(1.5)`, opacity: 1, offset: .25 },
    { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 30}px) translate(-50%, -50%) scale(1.1)`, opacity: 1, offset: .6 },
    { transform: `translate(${x1}px, ${y1}px) translate(-50%, -50%) scale(.5)`, opacity: .2 }
  ], { duration: 1100, easing: "cubic-bezier(.5, 0, .3, 1)" }).onfinish = () => {
    fly.remove();
    const c = $("clock"); c.classList.remove("gain"); void c.offsetWidth; c.classList.add("gain");
    chime([880, 1175]);
  };
  clockDraw();
}
function newCase() {
  found.clear(); combosDone.clear(); closedShown = false; lastFind = startT = performance.now(); clockReset();
  renderCasebook(); $("closed").classList.remove("on");
}

/* easter eggs: double-tap asks Holmes for a hint, five taps on the title switch to noir film */
function nearestClue() {
  const m = mapping();
  if (!m) return null;
  const cands = boxes.filter(b => b.conf >= 0.3 && !found.has(b.cls)).map(b => ({ b, x: m.x((b.x1 + b.x2) / 2), y: m.y((b.y1 + b.y2) / 2) }))
    .filter(p => src === "photos" || (p.x > 0 && p.y > 0 && p.x < W && p.y < H));
  if (src === "photos") cands.forEach(p => {  // the photo pans with the lens: this is where the lens and that clue meet
    p.x = (p.b.x1 + p.b.x2) / 2 * W / m.fw; p.y = (p.b.y1 + p.b.y2) / 2 * H / m.fh;
  });
  cands.sort((a, b) => Math.hypot(a.x - lens.x, a.y - lens.y) - Math.hypot(b.x - lens.x, b.y - lens.y));
  return cands[0] || null;
}
function holmesHint(line) {
  const c = nearestClue();
  if (!c) { if (line !== false) toast("Nothing new here, Watson. Try another angle."); return false; }
  lens.tx = c.x; lens.ty = Math.max(lensR() * 0.4, c.y); lens.placed = true;
  if (line !== false) toast(line || QUOTES[Math.floor(Math.random() * QUOTES.length)]);  // Pip speaks for himself
  return true;
}
let brandTaps = [];
$("brand").addEventListener("click", () => {
  const now = performance.now();
  brandTaps = brandTaps.filter(t => now - t < 2500).concat(now);
  if (brandTaps.length >= 5) {
    brandTaps = []; S.noir = !S.noir; save(); syncSettings();
    toast(S.noir ? "Noir film on. Welcome to 1891." : "Back to colour.");
    chime(S.noir ? [392, 330, 262] : [523, 659]);
  }
});

/* ------------------------------------------------------------------ Pip, the detective's beagle (js/pip.js)
   His tail wags faster the closer the glass is to a clue you have not found. Tap him and he sniffs one out.
   Left alone too long he falls asleep. And he has opinions about some clues. */
const pip = document.createElement("button");
pip.id = "fpip"; pip.className = "pip" + (localStorage.getItem("sherlock-golden") ? " gold" : "");
pip.setAttribute("aria-label", "Pip the beagle: tap for a sniff");
pip.innerHTML = `<span class="pip-bubble"></span>${window.Pip ? Pip.svg() : ""}`;
$("casebook").prepend(pip);
let pipT = 0, pipMoodT = 0, pipLast = performance.now();
function pipSay(text, ms = 3200) {
  pip.said = text; pip.querySelector(".pip-bubble").textContent = t(text);
  pip.classList.add("talk"); clearTimeout(pipT); pipT = setTimeout(() => pip.classList.remove("talk"), ms);
}
function pipMood(m, ms = 1600) {
  pip.classList.remove("happy", "shock", "flip"); void pip.offsetWidth; pip.classList.add(m);
  clearTimeout(pipMoodT); pipMoodT = setTimeout(() => pip.classList.remove(m), ms);
}
function bark() { chime([196, 147]); if (S.buzz) navigator.vibrate?.([25, 30, 25]); }
let pipTaps = [];
pip.addEventListener("click", e => {
  e.stopPropagation();
  const now = performance.now();
  pipLast = now;
  if (pip.classList.contains("sleep")) { pip.classList.remove("sleep"); pipMood("shock", 900); pipSay("Wha? I was thinking. With my eyes closed."); return; }
  pipTaps = pipTaps.filter(t => now - t < 2500).concat(now);
  if (pipTaps.length >= 6) { pipTaps = []; pipMood("flip", 1100); bark(); pipSay("A backflip! Now give me a clue to find."); return; }
  bark(); pipMood("happy", 900);
  if (!model || !running) { pipSay("Woof! Open the case first."); return; }
  pipSay(holmesHint(false) ? "Sniff sniff… over there!" : "Nothing here. Try a new angle, human.", 2600);
});
setInterval(() => {  // warmer / colder, and a nap when nothing happens
  const now = performance.now();
  if (!running || $("intro").classList.contains("on") || document.hidden) return;
  if (now - Math.max(lastFind, pipLast) > 45000) { pip.classList.remove("warm", "hot"); pip.classList.add("sleep"); return; }
  const c = S.mode === "full" ? null : nearestClue();
  const d = c ? Math.hypot(c.x - lens.x, c.y - lens.y) / Math.min(W, H) : 9;
  pip.classList.toggle("hot", d < 0.22);
  pip.classList.toggle("warm", d >= 0.22 && d < 0.45);
}, 300);
// some clues get a comment, some pairs get a bonus stamp
const PIP_SAYS = { magnifying_glass: "Another magnifier! Are you replacing me?", umbrella: "Of course there's an umbrella. It's always raining here.",
  footprint: "Footprints! My favourite. Sniff…", tiny_key: "The tiny key! Even my nose missed that one.", stolen_cini: "THE ÇİNİ! Good human!",
  hat: "Nice hat. Mine is better.", suspect_mask: "A mask… very suspicious.", phone: "Is that the phone you're holding? Very meta." };
const COMBOS = [[["tiny_key", "safe"], "Safe cracked", "the key fits the safe"], [["person", "suspect_mask"], "Unmasked", "the suspect is a person after all"],
  [["footprint", "fingerprint"], "Forensics", "prints from both ends"], [["letter", "case_file"], "Paper trail", "read everything twice"],
  [["hat", "glasses", "umbrella"], "Disguise kit", "the thief dressed for London"]];
const combosDone = new Set();
function pipFound(b) {
  pipLast = performance.now();
  pip.classList.remove("sleep");
  pipMood(b.name === "stolen_cini" ? "flip" : "happy", 1100);
  if (PIP_SAYS[b.name]) pipSay(PIP_SAYS[b.name]);
  const names = new Set([...found.keys()].map(c => CLASSES[c]));
  const combo = COMBOS.find(([need, t]) => !combosDone.has(t) && need.includes(b.name) && need.every(n => names.has(n)));
  if (combo) { combosDone.add(combo[1]); setTimeout(() => { stamp(combo[1], combo[2]); chime([784, 988, 1175]); }, 1500); }
  if (found.size === CLASSES.length) {
    localStorage.setItem("sherlock-golden", 1); pip.classList.add("gold");
    setTimeout(() => { stamp("All 18", "Pip earns the golden hat"); pipSay("All eighteen! Golden hat, forever. You're the real Sherlock."); }, 2600);
  }
}
// shake the phone: thunder and lightning on demand, and Pip does not like it
let lastShake = 0;
function onMotion(e) {
  const a = e.accelerationIncludingGravity || e.acceleration;
  if (!a || !running) return;
  const g = Math.hypot(a.x || 0, a.y || 0, a.z || 0), now = performance.now();
  if (g > 26 && now - lastShake > 4000) {
    lastShake = now; boltAt = now; nextBolt = now + 9000; thunder();
    pip.classList.remove("sleep"); pipMood("shock", 1400); pipSay("Thunder! I'm not scared. You're scared.");
  }
}
function listenShake() {  // iPhone asks for permission, and only during a tap
  try {
    const ask = window.DeviceMotionEvent?.requestPermission;
    if (ask) ask().then(r => r === "granted" && addEventListener("devicemotion", onMotion)).catch(() => { });
    else addEventListener("devicemotion", onMotion);
  } catch { }
}

/* ------------------------------------------------------------------ drawing */
// soft drifting fog for the dark part of the screen: random dots blown up with smoothing look like clouds
const fog = (() => {
  // random dots on a small tile, blurred on a 3 x 3 copy of itself and cut from the middle, so the edges join up
  const n = 96, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d"), img = g.createImageData(n, n);
  for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 120; img.data[i + 1] = 132; img.data[i + 2] = 150; img.data[i + 3] = Math.random() * 120; }
  g.putImageData(img, 0, 0);
  const T = 768, wide = document.createElement("canvas"); wide.width = wide.height = T * 3;
  const wg = wide.getContext("2d"); wg.imageSmoothingQuality = "high"; wg.filter = "blur(18px)";
  for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) wg.drawImage(c, x * T, y * T, T, T);
  const big = document.createElement("canvas"); big.width = big.height = T;
  big.getContext("2d").drawImage(wide, T, T, T, T, 0, 0, T, T);
  return big;
})();
function drawFog(now, alpha) {
  if (alpha <= 0.01) return;
  ctx.save(); ctx.globalAlpha = alpha;
  for (const [sp, sc, o] of [[0.012, 1.4, 0], [-0.008, 2.1, 300]]) {
    const size = fog.width * sc * dpr, ox = ((now * sp * dpr) % size + size) % size, oy = (o * dpr + now * sp * 0.3 * dpr) % size;
    for (let x = -size + ox; x < W; x += size) for (let y = -size + oy; y < H; y += size) ctx.drawImage(fog, x, y, size, size);
  }
  ctx.restore();
}
const ripples = [];
// London weather: rain over the dark, and lightning that lights the whole room for a moment (a free look around)
const drops = Array.from({ length: 110 }, () => ({ x: Math.random(), y: Math.random(), v: 0.9 + Math.random() * 0.8, l: 0.5 + Math.random() }));
let nextBolt = performance.now() + 9000, boltAt = -1e9, lastRain = 0;
function boltLevel(now) {
  const t = (now - boltAt) / 1000;
  if (t < 0 || t > 1.2) return 0;
  return Math.max(t < 0.06 ? t / 0.06 : 0, t > 0.18 && t < 0.3 ? 0.85 : 0, Math.max(0, 1 - t / 1.2) * (t >= 0.06 ? 0.4 : 0));
}
function thunder() {
  if (S.buzz) navigator.vibrate?.([30, 60, 90]);
  if (!S.sound) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const n = audio.sampleRate * 2.2, buf = audio.createBuffer(1, n, audio.sampleRate), d = buf.getChannelData(0);
    for (let i = 0, last = 0; i < n; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = last * 3.5 * Math.pow(1 - i / n, 1.6); }
    const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
    f.type = "lowpass"; f.frequency.value = 240; g.gain.value = 0.9;
    s.buffer = buf; s.connect(f).connect(g).connect(audio.destination); s.start(audio.currentTime + 0.55);
  } catch { }
}
function drawRain(now, alpha) {
  const dt = Math.min(50, now - lastRain) / 1000; lastRain = now;
  if (alpha <= 0.02) return;
  ctx.save(); ctx.strokeStyle = `rgba(175,195,220,${alpha})`; ctx.lineWidth = 1.2 * dpr; ctx.beginPath();
  for (const d of drops) {
    d.y += d.v * dt * 1.1; d.x -= d.v * dt * 0.12;
    if (d.y > 1.05) { d.y = -0.05; d.x = Math.random() * 1.1; }
    if (d.x < -0.05) d.x += 1.1;
    const x = d.x * W, y = d.y * H, len = d.l * 22 * dpr;
    ctx.moveTo(x, y); ctx.lineTo(x - len * 0.12, y + len);
  }
  ctx.stroke(); ctx.restore();
}
// frame -> screen: the scene fills the screen. A photo that is wider (or taller) than the screen pans with the lens,
// so moving the glass to the edge shows that side of the photo (a portrait phone still sees the whole landscape photo).
function mapping() {
  const [fw, fh] = frameSize();
  if (!fw) return null;
  const k = Math.max(W / fw, H / fh);
  let ox = (W - fw * k) / 2, oy = (H - fh * k) / 2;
  if (src === "photos") {
    const fx = Math.min(1, Math.max(0, lens.x / W)), fy = Math.min(1, Math.max(0, lens.y / H));
    ox = (W - fw * k) * fx; oy = (H - fh * k) * fy;
  }
  return { k, ox, oy, fw, fh, x: v => ox + v * k, y: v => oy + v * k };
}
function drawFrame(m) {
  ctx.save();
  if (S.noir) ctx.filter = "grayscale(1) sepia(.35) contrast(1.15) brightness(.92)";
  if (src === "cam" && S.camera === "user") { ctx.translate(W, 0); ctx.scale(-1, 1); }  // selfie camera feels natural mirrored
  ctx.drawImage(frame(), m.ox, m.oy, m.fw * m.k, m.fh * m.k);
  ctx.restore();
}
const hex2rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
function drawBox(b, m, z = 1) {
  const mirror = src === "cam" && S.camera === "user";
  let x1 = m.x(b.x1), x2 = m.x(b.x2);
  if (mirror) [x1, x2] = [W - x2, W - x1];
  const y1 = m.y(b.y1), y2 = m.y(b.y2), w = x2 - x1, h = y2 - y1;
  const c = COLORS[b.cls % COLORS.length], lw = 2.6 * dpr / z, fs = 13 * dpr / z, k = Math.min(w, h) * 0.28;
  ctx.strokeStyle = hex2rgba(c, 0.5); ctx.lineWidth = lw * 0.6; ctx.strokeRect(x1, y1, w, h);
  ctx.fillStyle = hex2rgba(c, 0.1); ctx.fillRect(x1, y1, w, h);
  ctx.strokeStyle = c; ctx.lineWidth = lw * 1.5; ctx.lineCap = "square";
  ctx.beginPath();
  ctx.moveTo(x1, y1 + k); ctx.lineTo(x1, y1); ctx.lineTo(x1 + k, y1);
  ctx.moveTo(x2 - k, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + k);
  ctx.moveTo(x2, y2 - k); ctx.lineTo(x2, y2); ctx.lineTo(x2 - k, y2);
  ctx.moveTo(x1 + k, y2); ctx.lineTo(x1, y2); ctx.lineTo(x1, y2 - k);
  ctx.stroke();
  if (S.labels) {
    ctx.font = `600 ${fs}px "JetBrains Mono", monospace`; ctx.textBaseline = "top";
    const t = `${b.name} ${(b.conf * 100).toFixed(0)}%`, tw = ctx.measureText(t).width + fs * 0.8, th = fs * 1.45;
    const ty = y1 - th < 0 ? y1 : y1 - th;
    ctx.fillStyle = c; ctx.fillRect(x1 - lw * 0.75, ty, tw, th);
    ctx.fillStyle = "#14100b"; ctx.fillText(t, x1 - lw * 0.75 + fs * 0.4, ty + fs * 0.22);
  }
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}
function drawLensRim(R) {
  const { x, y } = lens, lw = Math.max(6, R * 0.075);
  ctx.save();
  // handle, down and to the right
  const a = Math.PI / 4, hx = x + Math.cos(a) * (R + lw * 0.4), hy = y + Math.sin(a) * (R + lw * 0.4);
  ctx.lineCap = "round"; ctx.strokeStyle = "#4a2f1c"; ctx.lineWidth = lw * 1.9;
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + Math.cos(a) * R * 0.85, hy + Math.sin(a) * R * 0.85); ctx.stroke();
  ctx.strokeStyle = "#7a4f2c"; ctx.lineWidth = lw * 1.1; ctx.stroke();
  // brass ring
  const g = ctx.createLinearGradient(x - R, y - R, x + R, y + R);
  g.addColorStop(0, "#f0d28c"); g.addColorStop(0.45, "#c3954a"); g.addColorStop(1, "#7d5a26");
  ctx.strokeStyle = g; ctx.lineWidth = lw;
  ctx.beginPath(); ctx.arc(x, y, R + lw / 2, 0, Math.PI * 2); ctx.stroke();
  // glass sheen
  const s = ctx.createRadialGradient(x - R * 0.35, y - R * 0.4, R * 0.05, x, y, R);
  s.addColorStop(0, "rgba(255,255,255,.22)"); s.addColorStop(0.35, "rgba(255,255,255,.04)"); s.addColorStop(1, "rgba(98,214,227,.08)");
  ctx.fillStyle = s; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function draw(now) {
  requestAnimationFrame(draw);
  resize();
  ctx.fillStyle = "#050607"; ctx.fillRect(0, 0, W, H);
  const m = src && mapping();
  if (!m) return;
  drawFrame(m);
  const shown = boxes.filter(b => b.conf >= S.conf);

  if (S.mode === "full") {  // presenter mode: every clue, no darkness
    shown.forEach(b => { const p = drawBox(b, m); if (!found.has(b.cls)) discover(b, p.x, p.y); });
    drawRipples(now);
    return;
  }
  const R = lensR(), z = S.mode === "lens" ? S.zoom : 1;
  lens.x += (lens.tx - lens.x) * 0.3; lens.y += (lens.ty - lens.y) * 0.3;

  // the night: darkest in the corners, creeping toward the lens until the next clue is found
  const creep = Math.min(1, (now - lastFind) / (S.dusk * 1000)), far = Math.hypot(W, H);
  if (now > nextBolt) {
    if (creep > 0.35 && !document.hidden) { boltAt = now; thunder(); }
    nextBolt = now + 11000 + Math.random() * 14000;
  }
  const flash = boltLevel(now);
  const outer = S.gloom * (0.4 + 0.6 * creep) * (1 - 0.85 * flash), reach = far - (far - R * 1.35) * creep;
  const g = ctx.createRadialGradient(lens.x, lens.y, R, lens.x, lens.y, Math.max(R * 1.36, reach));
  g.addColorStop(0, `rgba(4,5,7,${outer * 0.25})`); g.addColorStop(1, `rgba(4,5,7,${outer})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  drawFog(now, outer * 0.55);
  drawRain(now, 0.04 + outer * 0.26);
  if (flash) { ctx.fillStyle = `rgba(215,228,255,${0.28 * flash})`; ctx.fillRect(0, 0, W, H); }
  const since = now - lastFind;
  if (since < 700 && found.size) { ctx.fillStyle = `rgba(255,236,190,${0.22 * (1 - since / 700)})`; ctx.fillRect(0, 0, W, H); }

  // under the glass: the scene magnified, with the clues
  ctx.save();
  ctx.beginPath(); ctx.arc(lens.x, lens.y, R, 0, Math.PI * 2); ctx.clip();
  ctx.translate(lens.x, lens.y); ctx.scale(z, z); ctx.translate(-lens.x, -lens.y);
  drawFrame(m);
  for (const b of shown) {
    const mirror = src === "cam" && S.camera === "user";
    let cx = m.x((b.x1 + b.x2) / 2); if (mirror) cx = W - cx;
    const cy = m.y((b.y1 + b.y2) / 2), d = Math.hypot(cx - lens.x, cy - lens.y);
    if (d > R / z + Math.max(m.k * (b.x2 - b.x1), m.k * (b.y2 - b.y1)) / 2) continue;  // not under the glass at all
    drawBox(b, m, z);
    if (d < R / z * 0.85 && !found.has(b.cls)) discover(b, lens.x + (cx - lens.x) * z, lens.y + (cy - lens.y) * z);  // its centre is under the glass
  }
  ctx.restore();
  drawLensGlass(R, now);
  drawLensRim(R);
  drawRipples(now);
}
// inside the glass: a slow radar sweep while the night is closing in, and a thin coloured rim like real refraction
function drawLensGlass(R, now) {
  const { x, y } = lens;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.clip();
  if (ctx.createConicGradient) {
    const a = (now / 1400) % (Math.PI * 2), sw = ctx.createConicGradient(a, x, y);
    sw.addColorStop(0, "rgba(98,214,227,.20)"); sw.addColorStop(0.09, "rgba(98,214,227,0)"); sw.addColorStop(1, "rgba(98,214,227,0)");
    ctx.fillStyle = sw; ctx.fillRect(x - R, y - R, R * 2, R * 2);
  }
  ctx.lineWidth = 2 * dpr;
  ctx.strokeStyle = "rgba(98,214,227,.35)"; ctx.beginPath(); ctx.arc(x + 1.5 * dpr, y, R - 3 * dpr, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "rgba(255,110,90,.25)"; ctx.beginPath(); ctx.arc(x - 1.5 * dpr, y, R - 3 * dpr, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
// ink rings where a clue was found
function drawRipples(now) {
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i], t = (now - r.t) / 900;
    if (t >= 1) { ripples.splice(i, 1); continue; }
    ctx.save();
    for (const [lag, col] of [[0, "226,189,120"], [0.18, "217,72,60"]]) {
      const tt = Math.max(0, t - lag); if (!tt) continue;
      ctx.strokeStyle = `rgba(${col},${(1 - tt) * 0.9})`; ctx.lineWidth = (5 - tt * 4) * dpr;
      ctx.beginPath(); ctx.arc(r.x, r.y, (12 + tt * 90) * dpr, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ settings sheet */
const fmt = { lens: v => `${Math.round(v * 100)}%`, zoom: v => `${v}×`, gloom: v => `${Math.round(v * 100)}%`, dusk: v => `${v} s`, conf: v => v.toFixed(2) };
function syncSettings() {
  document.querySelectorAll(".seg").forEach(seg => seg.querySelectorAll("button").forEach(b => b.classList.toggle("on", String(S[seg.dataset.key]) === b.dataset.v)));
  document.querySelectorAll("#settings input[type=range]").forEach(i => { i.value = S[i.dataset.key]; });
  document.querySelectorAll("#settings output").forEach(o => { o.textContent = fmt[o.dataset.for](S[o.dataset.for]); });
  document.querySelectorAll("#settings input[type=checkbox]").forEach(i => { i.checked = !!S[i.dataset.key]; });
  renderCasebook();
}
document.querySelectorAll(".seg").forEach(seg => seg.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const k = seg.dataset.key;
  S[k] = typeof DEFAULTS[k] === "number" ? +b.dataset.v : b.dataset.v;
  save(); syncSettings();
  if (k === "camera" && src === "cam") openCam().catch(err => toast(err.message || String(err)));
  if (k === "goal" && found.size < S.goal) closedShown = false;
  if (k === "timer") clockReset();
}));
document.querySelectorAll("#settings input").forEach(i => i.addEventListener("input", () => {
  S[i.dataset.key] = i.type === "checkbox" ? i.checked : +i.value;
  save(); syncSettings();
}));
$("gear").onclick = () => { syncSettings(); showDevice(); $("settings").classList.add("on"); };
$("close-set").onclick = () => $("settings").classList.remove("on");
$("settings").addEventListener("click", e => { if (e.target.id === "settings") $("settings").classList.remove("on"); });
$("reset").onclick = () => { newCase(); $("settings").classList.remove("on"); toast("A new case. The night is young."); };
$("switch-src").onclick = async () => {
  $("settings").classList.remove("on");
  try { src === "cam" ? await openPhoto(photoIdx) : await openCam(); }
  catch (e) { toast(e.message || String(e)); }
};
$("next-photo").onclick = () => openPhoto(photoIdx + 1).catch(e => toast(e.message || String(e)));
$("keep").onclick = () => $("closed").classList.remove("on");
$("again").onclick = () => { newCase(); if (src === "photos") openPhoto(photoIdx + 1); };

/* ------------------------------------------------------------------ start */
async function start(kind) {
  audio ??= (() => { try { return new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } })();  // needs the tap
  try {
    if (kind === "cam") await openCam(); else await openPhoto(0);
  } catch (e) {
    $("intro-note").textContent = (e.name === "NotAllowedError" ? t("Camera permission was refused.") : e.message || String(e)) + " " + t("You can still search the evidence photos.");
    return;
  }
  $("intro").classList.remove("on");
  newCase();
  if (!model) say(`Loading the detective (about 10 MB, once)…`);
  if (!running) { running = true; detectLoop(); }
  if (!loading.ready && !loading.failed) showLoad(loading.step);
  toast(kind === "cam" ? "Move the glass over things. Double-tap for a hint." : "Drag the glass over the photo. Double-tap for a hint.", 3600);
  const h = new Date().getHours();
  setTimeout(() => pipSay(h >= 22 || h < 5 ? "Working late, detective? So is the thief." : "Hi, I'm Pip. My tail wags faster near a clue.", 4200), 4000);
}
$("go-cam").onclick = () => { listenShake(); start("cam"); };
$("go-photos").onclick = () => { listenShake(); start("photos"); };
if (!PHOTOS.length) $("go-photos").hidden = true;
if (!isSecureContext) $("intro-note").textContent = t("This link is not https, so the phone will not open the camera. The evidence photos still work.");
// a language change redraws the text this script wrote
document.addEventListener("langchange", () => { closedTitles(); showLoad(loading.step, loading.text, loading.detail); showDevice(); renderCasebook(); if (pip.said) pip.querySelector(".pip-bubble").textContent = t(pip.said); });
syncSettings();
requestAnimationFrame(draw);
if (Q.get("src") === "photos" || Q.get("src") === "evidence") start("photos");
