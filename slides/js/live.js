/* Live investigation: @ultralytics/yolo on WebGPU (CPU/wasm fallback) for the demo slide and the tiling plot twist. */
import { YOLO } from "../vendor/yolo/dist/index.js";

const D = window.DECK || {};
const { CLASSES, COLORS } = window.SHERLOCK;
const MODELS = { sherlock: D.models?.sherlock || "models/sherlock-yolo26n.onnx", pose: D.models?.pose || "models/yolo26n-pose.onnx" };
const SKELETON = [[15, 13], [13, 11], [16, 14], [14, 12], [11, 12], [5, 11], [6, 12], [5, 6], [5, 7], [6, 8], [7, 9], [8, 10], [1, 2], [0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6]];
const loaded = {};
let gpuStatus = "checking", gpuNote = "";

// A software adapter (SwiftShader, "fallback") is far slower than the wasm CPU build, so it counts as no WebGPU.
// ?device=cpu or ?device=webgpu overrides the choice.
async function checkGpu() {
  const forced = new URLSearchParams(location.search).get("device");
  if (forced === "cpu" || forced === "webgpu") { gpuStatus = forced; gpuNote = "forced by ?device"; return; }
  try {
    const a = navigator.gpu && await navigator.gpu.requestAdapter();
    if (!a) { gpuStatus = "cpu"; gpuNote = navigator.gpu ? "no GPU adapter" : "browser has no WebGPU"; return; }
    const soft = a.isFallbackAdapter || a.info?.isFallbackAdapter || /swiftshader/i.test(a.info?.architecture || "");
    gpuStatus = soft ? "cpu" : "webgpu";
    gpuNote = soft ? "only a software GPU" : (a.info?.vendor || "");
  } catch (e) { gpuStatus = "cpu"; gpuNote = "WebGPU error"; }
}
const gpuReady = checkGpu();
async function getModel(k) {
  await gpuReady;
  if (!loaded[k]) loaded[k] = YOLO.load(MODELS[k], { device: gpuStatus }).catch(e => { loaded[k] = null; throw e; });
  return loaded[k];
}
const imgCache = {};
function bitmap(url) {
  if (!imgCache[url]) imgCache[url] = fetch(url).then(r => { if (!r.ok) throw new Error(url + " " + r.status); return r.blob(); }).then(b => createImageBitmap(b));
  return imgCache[url];
}
const hex2rgba = (h, a) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/* detective-style overlay: thin frame, heavy corner brackets, typed evidence tag */
function drawBoxes(ctx, boxes, scale = 1, opts = {}) {
  // sizes are in screen pixels: divide by how much the canvas is scaled down on the stage
  const shown = ctx.canvas.clientWidth || ctx.canvas.width, k0 = ctx.canvas.width / shown;
  const lw = 2.4 * k0 * scale, fs = 17 * k0 * scale;
  ctx.save();
  ctx.font = `600 ${fs}px "JetBrains Mono", monospace`;
  ctx.textBaseline = "top";
  boxes.forEach((b, j) => {
    const c = b.cls in (opts.palette || {}) ? opts.palette[b.cls] : COLORS[b.cls % COLORS.length] || "#62d6e3";
    const x = b.x1, y = b.y1, w = b.x2 - b.x1, h = b.y2 - b.y1, k = Math.min(w, h) * .28;
    ctx.strokeStyle = hex2rgba(c, .55); ctx.lineWidth = lw * .6; ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = hex2rgba(c, .1); ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = c; ctx.lineWidth = lw * 1.6; ctx.lineCap = "square";
    ctx.beginPath();
    ctx.moveTo(x, y + k); ctx.lineTo(x, y); ctx.lineTo(x + k, y);
    ctx.moveTo(x + w - k, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + k);
    ctx.moveTo(x + w, y + h - k); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - k, y + h);
    ctx.moveTo(x + k, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - k);
    ctx.stroke();
    if (opts.labels !== false) {
      const t = `${b.name} ${b.conf.toFixed(2)}`, tw = ctx.measureText(t).width + fs * .8, th = fs * 1.45;
      const ty = y - th < 0 ? y + lw : y - th;
      ctx.fillStyle = c; ctx.fillRect(x - lw * .8, ty, tw, th);
      ctx.fillStyle = "#14100b"; ctx.fillText(t, x - lw * .8 + fs * .4, ty + fs * .22);
    }
  });
  ctx.restore();
}
function drawPose(ctx, kps, scale = 1) {
  const lw = 3 * ctx.canvas.width / (ctx.canvas.clientWidth || ctx.canvas.width) * scale;
  ctx.save();
  for (const k of kps) {
    const p = k.points;
    ctx.strokeStyle = "rgba(226,189,120,.9)"; ctx.lineWidth = lw; ctx.lineCap = "round";
    for (const [a, b] of SKELETON) if (p[a]?.[2] > .4 && p[b]?.[2] > .4) { ctx.beginPath(); ctx.moveTo(p[a][0], p[a][1]); ctx.lineTo(p[b][0], p[b][1]); ctx.stroke(); }
    ctx.fillStyle = "#62d6e3";
    for (const q of p) if (q[2] > .4) { ctx.beginPath(); ctx.arc(q[0], q[1], lw * 1.5, 0, 7); ctx.fill(); }
  }
  ctx.restore();
}
function nms(boxes, thr = .5) {
  boxes.sort((a, b) => b.conf - a.conf);
  const out = [];
  const iou = (a, b) => { const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)), iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)), i = ix * iy; return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i); };
  const inside = (a, b) => { const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)), iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)); return ix * iy / ((a.x2 - a.x1) * (a.y2 - a.y1)); };
  for (const b of boxes) if (!out.some(o => o.cls === b.cls && (iou(o, b) > thr || inside(b, o) > .8))) out.push(b);
  return out;
}
const failMsg = e => `${e.message || e}<small>${location.protocol === "file:" ? "Open the deck over http: run <b>python -m http.server</b> in the slides folder, then go to localhost:8000" : "The first load needs internet to fetch ONNX Runtime Web. Check the console."}</small>`;

/* ================================================================== live slide */
(() => {
  const s = document.querySelector('[data-hook="live"]');
  const canvas = document.getElementById("live-canvas"), ctx = canvas.getContext("2d");
  const overlay = document.getElementById("live-overlay");
  const L = id => document.getElementById(id);
  const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true });
  const cctv = document.createElement("canvas"); cctv.width = 1280; cctv.height = 720;
  const cctx = cctv.getContext("2d");
  const EVIDENCE = D.demo?.evidence || [], CCTV = D.demo?.cctv || [];
  const Q = new URLSearchParams(location.search);  // ?src=evidence|cctv|cam&model=sherlock|pose|both, handy when there is no webcam
  let mode = ["sherlock", "pose", "both"].includes(Q.get("model")) ? Q.get("model") : "sherlock";
  let src = ["cam", "evidence", "cctv"].includes(Q.get("src")) ? Q.get("src") : window.deckPhone ? "evidence" : "cam";  // a phone in the slides shows the photos; its camera game is the field kit
  let running = false, busy = false, stream = null, conf = .4;
  let evIdx = 0, evT = 0, ccIdx = 0, ccT0 = performance.now(), frames = 0, fpsT = performance.now();
  const enabled = new Set(CLASSES.map((c, i) => i));
  const lastSeen = {};
  let evidenceNo = 0;

  const say = (html, spin = false) => { overlay.innerHTML = html ? (spin ? '<div class="spin"></div>' : "") + t(html) : ""; };
  const mark = () => {
    s.querySelectorAll("[data-model]").forEach(b => b.classList.toggle("on", b.dataset.model === mode));
    s.querySelectorAll("[data-src]").forEach(b => b.classList.toggle("on", b.dataset.src === src));
    L("live-src-label").textContent = t({ cam: "LIVE · WEBCAM", evidence: "EVIDENCE ROOM", cctv: "CCTV · CAM 03" }[src]);
  };
  // class chips
  L("chips").innerHTML = CLASSES.map((c, i) => `<button class="on" data-c="${i}" style="--c:${COLORS[i]}">${c}</button>`).join("") + `<button class="on" data-c="all" style="--c:#c3954a">all</button>`;
  L("chips").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.c === "all") {
      const on = enabled.size !== CLASSES.length;
      CLASSES.forEach((c, i) => on ? enabled.add(i) : enabled.delete(i));
    } else { const i = +b.dataset.c; enabled.has(i) ? enabled.delete(i) : enabled.add(i); }
    L("chips").querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.c === "all" ? enabled.size === CLASSES.length : enabled.has(+x.dataset.c)));
  });
  L("conf").addEventListener("input", e => { conf = +e.target.value; L("conf-v").textContent = conf.toFixed(2); });

  // the camera is only on while the live slide is on screen: "visit" changes when you leave, so a camera that answers
  // after you already moved on (fast arrow presses, a jump from the overview) is switched off at once
  let visit = 0, here = false;
  async function startCam() {
    if (stream) return true;
    const mine = visit;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (mine !== visit || !here) { st.getTracks().forEach(t => t.stop()); return false; }
      stream = st; video.srcObject = stream; await video.play(); return true;
    } catch (e) { stream = null; return false; }
  }
  function stopCam() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }

  // simulated CCTV: slow pan/zoom over a wide still, desaturated, grain, scanlines, timestamp
  async function cctvFrame() {
    if (!CCTV.length) return null;
    const now = performance.now(), dur = 9000;
    if (now - ccT0 > dur) { ccIdx = (ccIdx + 1) % CCTV.length; ccT0 = now; }
    const img = await bitmap(CCTV[ccIdx]), p = (now - ccT0) / dur;
    const z = 1.0 + .18 * p, vw = img.width / z, vh = vw * 9 / 16 > img.height / z ? img.height / z : vw * 9 / 16;
    const sx = (img.width - vw) * (.15 + .7 * p), sy = (img.height - vh) * .5;
    cctx.filter = "grayscale(.75) contrast(1.15) brightness(.95)";
    cctx.drawImage(img, sx, sy, vw, vh, 0, 0, 1280, 720);
    cctx.filter = "none";
    cctx.fillStyle = "rgba(0,0,0,.12)";
    for (let y = (now / 40) % 4; y < 720; y += 4) cctx.fillRect(0, y, 1280, 1);
    const t = new Date(Date.UTC(2026, 11, 4, 20, 47, 0) + (now % 600000));
    cctx.font = "600 24px 'JetBrains Mono', monospace"; cctx.fillStyle = "rgba(255,255,255,.85)";
    cctx.fillText("CAM 03  GALLERY 3", 28, 44);
    cctx.fillText(t.toISOString().slice(0, 19).replace("T", "  "), 900, 44);
    return cctv;
  }
  async function input() {
    if (src === "cam") return video.readyState >= 2 ? video : null;
    if (src === "cctv") return cctvFrame();
    if (!EVIDENCE.length) return null;
    if (performance.now() - evT > 4500) { evIdx = (evIdx + 1) % EVIDENCE.length; evT = performance.now(); }
    return bitmap(EVIDENCE[evIdx]);
  }
  function logEvidence(boxes) {
    const now = performance.now();
    for (const b of boxes) {
      if (now - (lastSeen[b.cls] || -1e9) > 6000) {
        evidenceNo++;
        const t = new Date().toTimeString().slice(0, 8);
        const div = document.createElement("div");
        div.innerHTML = `${t} <i>${window.t("EVIDENCE")} #${String(evidenceNo).padStart(2, "0")}</i> ${b.name} ${b.conf.toFixed(2)}`;
        L("evlog").prepend(div);
        while (L("evlog").children.length > 14) L("evlog").lastChild.remove();
      }
      lastSeen[b.cls] = now;
    }
  }
  async function loop() {
    if (!running) return;
    if (busy) return requestAnimationFrame(loop);
    busy = true;
    try {
      const inp = await input();
      if (!inp) { busy = false; return requestAnimationFrame(loop); }
      const want = mode === "both" ? ["sherlock", "pose"] : [mode];
      const models = await Promise.all(want.map(getModel));
      const rs = [];
      for (let j = 0; j < models.length; j++) {
        const opt = { conf };
        if (want[j] === "sherlock" && enabled.size !== CLASSES.length) opt.classes = [...enabled];
        rs.push(await models[j].predict(inp, opt));
      }
      if (!running) return;
      const w = inp.videoWidth || inp.width, h = inp.videoHeight || inp.height;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.drawImage(inp, 0, 0, w, h);
      let n = 0, ms = 0;
      const seen = [], kps = [];
      rs.forEach((r, j) => {
        if (want[j] === "pose") { kps.push(...r.keypoints); seen.push(...r.boxes.map(b => ({ ...b, name: "person" }))); }
        else seen.push(...r.boxes.filter(b => enabled.has(b.cls) && !(mode === "both" && b.name === "person")));
      });
      deduceFrame(seen, kps);
      rs.forEach((r, j) => {
        ms += r.speed.inference;
        if (want[j] === "pose") { drawPose(ctx, r.keypoints); drawBoxes(ctx, r.boxes, 1, { palette: { 0: "#9aa7b4" }, labels: mode !== "both" }); n += r.boxes.length; }
        else { const bx = r.boxes.filter(b => enabled.has(b.cls)); drawBoxes(ctx, bx); logEvidence(bx); n += bx.length; }
      });
      say("");
      frames++;
      const now = performance.now();
      if (now - fpsT > 500) { L("t-fps").textContent = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; }
      L("t-ms").textContent = ms.toFixed(1) + " ms";
      L("t-dev").textContent = models[0].device === "webgpu" ? "WebGPU" : "CPU";
      L("t-dev").title = gpuNote;
      L("t-n").textContent = n;
      L("live-coords").textContent = `${w}×${h} · conf ≥ ${conf.toFixed(2)} · ${models[0].device}`;
      try { localStorage.setItem("sherlock-speed", JSON.stringify({ ms: rs[0].speed.inference, dev: models[0].device === "webgpu" ? "WebGPU" : "CPU" })); } catch (e) { }
    } catch (e) {
      console.error(e); say(failMsg(e)); running = false; busy = false; return;
    } finally { busy = false; }
    requestAnimationFrame(loop);
  }
  async function go() {
    mark();
    await gpuReady;
    if (!here) return;
    if (src === "cam") {
      say("Asking for the webcam…", true);
      const ok = await startCam();
      if (!here) return;  // we left the slide while the browser was asking
      if (!ok) {
        say("No webcam access<small>Switching to the evidence room photos.</small>");
        src = "evidence"; mark(); await new Promise(r => setTimeout(r, 1200));
      }
    }
    if (src !== "cam") stopCam();
    const want = mode === "both" ? ["sherlock", "pose"] : [mode];
    if (!want.every(k => loaded[k])) say(`${t("Loading {m} model on {d}…", { m: want.join(" + "), d: gpuStatus === "webgpu" ? "WebGPU" : `CPU (${gpuNote})` })}<small>${t("The first load also fetches ONNX Runtime Web (about 25 MB, cached afterwards)")}</small>`, true);
    try { await Promise.all(want.map(getModel)); } catch (e) { console.error(e); say(failMsg(e)); return; }
    if (!here) { stopCam(); return; }
    if (!running) { running = true; loop(); }
  }
  s.querySelectorAll("[data-model]").forEach(b => b.onclick = () => { mode = b.dataset.model; go(); });
  s.querySelectorAll("[data-src]").forEach(b => b.onclick = () => { src = b.dataset.src; evT = performance.now(); ccT0 = performance.now(); go(); });
  canvas.addEventListener("click", () => { if (src === "evidence") { evIdx = (evIdx + 1) % EVIDENCE.length; evT = performance.now(); } if (src === "cctv") { ccIdx = (ccIdx + 1) % CCTV.length; ccT0 = performance.now(); } });

  // YOLO Holmes: what the detections add up to, typed under the picture (D hides it)
  const dEl = L("deduce"), dT = L("deduce-t");
  let dShown = "", dShownAt = 0, dCand = "", dCandAt = 0, dType = 0;
  function typeLine(text) {
    clearInterval(dType); dShown = text; dShownAt = performance.now();
    let i = 0; dT.textContent = ""; dEl.classList.add("on");
    dType = setInterval(() => { dT.textContent = text.slice(0, ++i); if (i >= text.length) clearInterval(dType); }, 28);
  }
  function deduceFrame(boxes, kps) {
    if (!window.Holmes) return;
    const top = Holmes.deduce(boxes, kps)[0] || "";
    const now = performance.now();
    if (top !== dCand) { dCand = top; dCandAt = now; return; }
    if (top && top !== dShown && now - dCandAt > 900 && now - dShownAt > 4200) typeLine(top);  // steady for a moment, and the last line had time to be read
  }
  document.addEventListener("langchange", () => { mark(); dShown = dCand = ""; dShownAt = 0; });
  function deduceReset() { clearInterval(dType); dShown = dCand = ""; dShownAt = 0; dT.textContent = ""; dEl.classList.remove("on"); }

  window.deckHooks.live = {
    enter() { here = true; visit++; go(); getModel(mode === "pose" ? "sherlock" : "pose").catch(() => { }); },
    leave() { here = false; visit++; running = false; stopCam(); deduceReset(); },
    key(k) {
      if (k === "m" || k === "M") { mode = { sherlock: "pose", pose: "both", both: "sherlock" }[mode]; go(); }
      if (k === "d" || k === "D") L("deduce").classList.toggle("hide");
      if (k === "c" || k === "C") { src = { cam: "evidence", evidence: "cctv", cctv: "cam" }[src]; evT = ccT0 = performance.now(); go(); }
    },
  };
  dispatchEvent(new Event("hook-ready-live"));
})();

/* ================================================================== plot twist: tiling */
(() => {
  const s = document.querySelector('[data-hook="twist"]');
  const canvas = document.getElementById("twist-canvas"), ctx = canvas.getContext("2d");
  const overlay = document.getElementById("twist-overlay"), lens = document.getElementById("lensfx"), stamp = document.getElementById("clue-stamp");
  const SCENES = D.demo?.twist || [];
  const TWIST_CONF = D.demo?.twistConf || .3, SHOW_CONF = .5;
  let idx = 0, modeTw = "std", busy = false, revealed = false, asked = false;
  const L = id => document.getElementById(id);
  const say = (html, spin) => { overlay.innerHTML = html ? (spin ? '<div class="spin"></div>' : "") + t(html) : ""; };

  L("twist-thumbs").innerHTML = SCENES.map((t, i) => `<img src="${t}" data-i="${i}" alt="scene ${i + 1}">`).join("");
  L("twist-thumbs").addEventListener("click", e => { const im = e.target.closest("img"); if (im) { idx = +im.dataset.i; run("std"); } });
  s.querySelectorAll("[data-tw]").forEach(b => b.onclick = () => run(b.dataset.tw));

  function grid(W, H) {
    const tile = 640, ov = .2;
    const cols = Math.max(1, Math.ceil((W - tile * ov) / (tile * (1 - ov)))), rows = Math.max(1, Math.ceil((H - tile * ov) / (tile * (1 - ov))));
    const tw = Math.min(W, W / (cols - (cols - 1) * ov)), th = Math.min(H, H / (rows - (rows - 1) * ov));
    const out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([Math.round(c * (W - tw) / Math.max(1, cols - 1)), Math.round(r * (H - th) / Math.max(1, rows - 1)), Math.round(tw), Math.round(th)]);
    return { cols, rows, tiles: out };
  }
  let pending = null;
  const clean = new Map();
  async function cleanUrl(img) {
    if (!clean.has(img)) {
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      c.getContext("2d").drawImage(img, 0, 0);
      clean.set(img, c.toDataURL("image/jpeg", .92));
    }
    return clean.get(img);
  }
  async function run(m) {
    if (!SCENES.length) return;
    if (busy) { pending = m; return; }  // run it when the current pass finishes
    busy = true; modeTw = m;
    s.querySelectorAll("[data-tw]").forEach(b => b.classList.toggle("on", b.dataset.tw === m));
    s.querySelectorAll("#twist-thumbs img").forEach((im, i) => im.classList.toggle("on", i === idx));
    lens.classList.remove("on"); stamp.classList.remove("on");
    try {
      if (!loaded.sherlock) say("Loading the Sherlock model…", true);
      const model = await getModel("sherlock");
      const img = await bitmap(SCENES[idx]);
      const W = img.width, H = img.height;
      canvas.width = W; canvas.height = H;
      ctx.drawImage(img, 0, 0);
      const t0 = performance.now();
      let boxes;
      const g = grid(W, H);
      L("tw-grid").textContent = `${g.cols}×${g.rows}`;
      if (m === "std") boxes = (await model.predict(img, { conf: TWIST_CONF })).boxes;
      else {
        boxes = [...(await model.predict(img, { conf: TWIST_CONF })).boxes];
        ctx.save(); ctx.strokeStyle = "rgba(98,214,227,.22)"; ctx.setLineDash([14, 14]); ctx.lineWidth = 2 * W / canvas.offsetWidth;
        for (const [x, y, w, h] of g.tiles) {
          ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
          const tile = await createImageBitmap(img, x, y, w, h);
          const r = await model.predict(tile, { conf: TWIST_CONF });
          for (const b of r.boxes) boxes.push({ ...b, x1: b.x1 + x, x2: b.x2 + x, y1: b.y1 + y, y2: b.y2 + y });
          tile.close?.();
        }
        ctx.restore();
        boxes = nms(boxes);
      }
      const ms = performance.now() - t0;
      // keys are searched at the low threshold; other clues only shown when confident, so the key is not lost in noise
      boxes = boxes.filter(b => b.name === "tiny_key" || b.conf >= SHOW_CONF);
      drawBoxes(ctx, boxes, 1.1);
      say("");
      const keys = boxes.filter(b => b.name === "tiny_key" || b.name === "wristwatch");
      L("tw-keys").textContent = boxes.filter(b => b.name === "tiny_key").length;
      L("tw-n").textContent = boxes.length;
      L("tw-ms").textContent = ms.toFixed(0) + " ms";
      if (m === "tile" && keys.length) {
        revealed = true;
        const k = keys.sort((a, b) => (a.name === "tiny_key" ? -1 : 1) - (b.name === "tiny_key" ? -1 : 1) || b.conf - a.conf)[0];
        // offset* values are layout pixels inside the 1920x1080 stage, so the stage scale does not matter here
        const sc = canvas.offsetWidth / W, zoom = 3.5, size = 300, border = 14;
        const cx = (k.x1 + k.x2) / 2, cy = (k.y1 + k.y2) / 2;
        lens.style.left = (canvas.offsetLeft + cx * sc - size / 2) + "px";
        lens.style.top = (canvas.offsetTop + cy * sc - size / 2) + "px";
        lens.style.backgroundImage = `url(${await cleanUrl(img)})`;  // the clean photo, not the annotated canvas
        lens.style.backgroundSize = `${W * sc * zoom}px ${H * sc * zoom}px`;
        lens.style.backgroundPosition = `${-(cx * sc * zoom - size / 2 + border)}px ${-(cy * sc * zoom - size / 2 + border)}px`;
        requestAnimationFrame(() => lens.classList.add("on"));
        setTimeout(() => stamp.classList.add("on"), 500);
      }
    } catch (e) { console.error(e); say(failMsg(e)); }
    busy = false;
    if (pending) { const p = pending; pending = null; run(p); }
  }
  window.deckHooks.twist = {
    enter(back) { revealed = false; asked = back; idx = 0; run(back ? "tile" : "std"); },
    leave() { lens.classList.remove("on"); stamp.classList.remove("on"); },
    // the first → on this slide shows the tiled result, the next one moves on (also when there is nothing to show)
    next() { if (asked || !SCENES.length) return false; asked = true; run("tile"); return true; },
    key(k) { if (k === "t" || k === "T") run(modeTw === "std" ? "tile" : "std"); },
  };
  dispatchEvent(new Event("hook-ready-twist"));
})();
