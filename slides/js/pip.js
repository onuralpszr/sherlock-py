/* Pip, the detective's beagle: one SVG shared by the deck (walks along the progress bar) and the field kit (sniffs out
   clues). The parts have classes so css/pip.css can wag, blink, sniff, jump and sleep. */
"use strict";
window.Pip = (() => {
  let n = 0;
  const svg = () => {
    const id = "pipclip" + (n++);
    return `<svg class="pip-svg" viewBox="0 0 120 120" aria-hidden="true">
  <defs><clipPath id="${id}"><path d="M39 43C39 22 81 22 81 43Z"/></clipPath></defs>
  <g class="pip-shadow"><ellipse cx="60" cy="116" rx="38" ry="4" fill="rgba(0,0,0,.35)"/></g>
  <g class="pip-body">
    <path class="pip-tail" d="M38 94C26 92 18 82 20 68" fill="none" stroke="#c98a4b" stroke-width="7" stroke-linecap="round"/>
    <circle class="pip-tail pip-tip" cx="20" cy="68" r="4.5" fill="#f3dfbf"/>
    <ellipse cx="42" cy="106" rx="13" ry="9" fill="#b47a40"/>
    <ellipse cx="58" cy="92" rx="26" ry="22" fill="#c98a4b"/>
    <path d="M50 74C42 80 40 92 46 100C54 92 58 84 56 74Z" fill="#6b3f22" opacity=".85"/>
    <ellipse cx="63" cy="96" rx="12" ry="15" fill="#f3dfbf"/>
    <rect x="52" y="97" width="8" height="16" rx="4" fill="#c98a4b"/>
    <ellipse cx="56" cy="113" rx="7" ry="4" fill="#f3dfbf"/>
    <g class="pip-glass">
      <path d="M72 102L84 88" stroke="#6b3f22" stroke-width="5" stroke-linecap="round"/>
      <circle cx="93" cy="79" r="11" fill="rgba(98,214,227,.28)" stroke="#c3954a" stroke-width="4"/>
      <path d="M87 74a8 8 0 0 1 6-3" stroke="rgba(255,255,255,.7)" stroke-width="2" fill="none" stroke-linecap="round"/>
      <circle cx="72" cy="103" r="5.5" fill="#f3dfbf"/>
    </g>
  </g>
  <g class="pip-head">
    <path class="pip-ear pip-ear-l" d="M41 46C30 50 29 72 37 80C45 78 45 58 45 50Z" fill="#6b3f22"/>
    <path class="pip-ear pip-ear-r" d="M79 46C90 50 91 72 83 80C75 78 75 58 75 50Z" fill="#6b3f22"/>
    <circle cx="60" cy="57" r="21" fill="#c98a4b"/>
    <ellipse cx="60" cy="54" rx="4.5" ry="12" fill="#f3dfbf"/>
    <ellipse cx="60" cy="69" rx="13" ry="10" fill="#f3dfbf"/>
    <g class="pip-eyes"><circle cx="51" cy="54" r="3.3" fill="#2a1a12"/><circle cx="69" cy="54" r="3.3" fill="#2a1a12"/>
      <circle cx="52.2" cy="52.8" r="1.1" fill="#fff"/><circle cx="70.2" cy="52.8" r="1.1" fill="#fff"/></g>
    <ellipse class="pip-nose" cx="60" cy="63" rx="5" ry="3.6" fill="#2a1a12"/>
    <path d="M60 66.5v2.5M55 70.5q5 4 10 0" stroke="#6b3f22" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    <g class="pip-hat">
      <path class="pip-crown" d="M39 43C39 22 81 22 81 43Z"/>
      <g clip-path="url(#${id})" stroke="rgba(60,40,20,.55)" stroke-width="1.4"><path d="M47 22v22M54 22v22M61 22v22M68 22v22M75 22v22M38 30h44M38 37h44"/></g>
      <ellipse class="pip-brim" cx="60" cy="43" rx="24" ry="4"/>
      <path class="pip-brim" d="M47 44Q60 53 73 44Z"/>
      <circle class="pip-brim" cx="60" cy="25" r="2.6"/>
    </g>
  </g>
  <g class="pip-ball"><circle cx="60" cy="73" r="7.5" fill="#62d6e3"/><path d="M53.5 71q6.5 5 13 0" stroke="#fff" stroke-width="1.4" fill="none" opacity=".8"/></g>
  <text class="pip-z" x="86" y="34">z</text><text class="pip-z pip-z2" x="94" y="22">z</text>
  <text class="pip-bang" x="86" y="30">!</text>
</svg>`;
  };
  return { svg };
})();

/* ------------------------------------------------------------------ the deck: Pip follows the talk */
(() => {
  if (!document.getElementById("stage") || !window.deck) return;
  const html = document.documentElement;
  if (html.classList.contains("static") || window.deckPhone) return;
  const { slides } = window.deck;
  const LINES = {
    "Title": "Pip, assistant detective. Woof. Let's find that çini.",
    "The Detective": "That's my human. I do the sniffing.",
    "The Missing Kütahya Çini": "Sniff sniff… the thief went that way.",
    "The 18 Clues": "Eighteen clues! I can smell at least three.",
    "Vision Tasks as Detective Tools": "My only task is sniffing. Still undefeated.",
    "The Full Toolbox": "Detect and pose. Good picks, human.",
    "One CLI, Every Task": "yolo predict model=nose.pt",
    "Elementary: Three Lines": "Three lines? Even I can count to three.",
    "Why a Custom Dataset": "Nobody photographs a stolen çini. So we forge the evidence.",
    "The Pipeline": "Ball! Throw me the ball! (click me)",
    "The Second Way: Ultralytics Platform": "Two roads, same bone.",
    "ComfyUI Layout Prompts": "Tell it where the clue goes, it fetches.",
    "Scene Mix": "Museum, street, study… I've sniffed them all.",
    "Hard Negatives": "Not a key. Not a key. Not a key either.",
    "Auto-Annotation": "Thousands of labels and I didn't lift a paw.",
    "Dataset Report": "Count the bones before you train.",
    "Training YOLO26n": "Sit. Stay. Train. Good model!",
    "Per-class Results": "The tiny key is hard for my nose too.",
    "Live Demo": "Shh… live demo. Don't jinx it.",
    "Plot Twist: the Tiny Key": "!!!",
    "ONNX + WebGPU": "Runs on your GPU. No server bone needed.",
    "The Detective's Travel Kit": "Packed: ONNX, CoreML, LiteRT, OpenVINO, TensorRT. And treats.",
    "Real-World Cases": "Real cases need real data.",
    "Case Closed": "Case closed! Treat time?",
    "Questions": "Ask the human. I only bark."
  };
  const EXTRA = ["Woof.", "Data! Data! Data! And snacks.", "I see, and I also observe.", "Who's a good detective? Me.",
    "The game is afoot. All four of them.", "Star the repo and I get a treat.", "Elementary, my dear human."];
  const pip = document.createElement("button");
  pip.id = "pip"; pip.className = "pip"; pip.setAttribute("aria-label", "Pip the detective's beagle");
  pip.innerHTML = `<span class="pip-bubble"></span>${Pip.svg()}`;
  document.body.appendChild(pip);
  const bubble = pip.querySelector(".pip-bubble");
  const KEY = "sherlock-pip";
  if (localStorage.getItem(KEY) === "0") pip.classList.add("off");

  let shown = -1, x = 0, bubbleT = 0, moodT = 0;
  function speak(text, ms = 4200) {
    if (!text) return;
    pip.said = text;
    bubble.textContent = window.t ? window.t(text) : text;
    pip.classList.add("talk");
    clearTimeout(bubbleT); bubbleT = setTimeout(() => pip.classList.remove("talk"), ms);
  }
  function mood(m, ms) {
    pip.classList.remove("shock", "happy", "sniff", "flip", "catch");
    void pip.offsetWidth;
    if (m) pip.classList.add(m);
    clearTimeout(moodT); if (ms) moodT = setTimeout(() => pip.classList.remove(m), ms);
  }
  function place() {
    const i = window.deck.cur;
    if (i === shown) return;
    const back = i < shown;
    shown = i;
    const s = slides[i], w = pip.offsetWidth || 100;
    const nx = Math.max(12, Math.min(innerWidth - w - 12, i / Math.max(1, slides.length - 1) * innerWidth - w / 2));
    pip.classList.toggle("left", back);
    if (Math.abs(nx - x) > 2) { pip.classList.add("walk"); clearTimeout(pip.walkT); pip.walkT = setTimeout(() => pip.classList.remove("walk"), 1000); }
    x = nx; pip.style.setProperty("--x", nx + "px");
    pip.classList.toggle("right-half", nx > innerWidth / 2);
    pip.classList.toggle("gold", i === slides.length - 2 || i === slides.length - 1);
    const key = s.dataset.key || s.dataset.title || "";
    const line = LINES[key] || (s.classList.contains("chapter") ? "New chapter, new smells." : "");
    pip.classList.remove("talk");
    clearTimeout(pip.sayT);
    pip.sayT = setTimeout(() => {
      speak(line);
      if (/Plot Twist/.test(key)) mood("shock", 2400);
      else if (/Case Closed|Questions/.test(key)) mood("happy", 3000);
      else if (/Missing|Clues|Hard Negatives/.test(key)) mood("sniff", 2600);
    }, 1100);
  }
  setInterval(place, 200); place();
  document.addEventListener("langchange", () => { if (pip.said) bubble.textContent = t(pip.said); });
  addEventListener("resize", () => { shown = -1; place(); });

  // on the pipeline slide a click throws Pip a ball from the middle of the pipeline and he jumps to catch it
  let flying = false, catches = 0;
  const CATCH = ["Got it!", "Again! Again!", "Caught! Like a detection at conf 0.99.", "Fetch is just tracking with legs.", "Okay okay, back to the pipeline."];
  function throwBall() {
    if (flying) return;
    flying = true;
    pip.classList.remove("holding", "talk");
    const ball = document.createElement("div");
    ball.className = "pip-thrown";
    document.body.appendChild(ball);
    const r = pip.getBoundingClientRect();
    const x0 = innerWidth * .5, y0 = innerHeight * .42, tx = r.left + r.width * .5, ty = r.top + r.height * .45 - r.height * .3;
    const peak = Math.min(y0, ty) - innerHeight * .22, steps = 16, frames = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, x = x0 + (tx - x0) * t, y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * peak + t * t * ty;  // a lob
      frames.push({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${t * 720}deg)` });
    }
    ball.animate(frames, { duration: 950, easing: "cubic-bezier(.3, .1, .6, 1)", fill: "forwards" });
    setTimeout(() => mood("catch", 700), 560);  // jump to meet it
    setTimeout(() => {
      ball.remove(); flying = false;
      pip.classList.add("holding"); clearTimeout(pip.holdT); pip.holdT = setTimeout(() => pip.classList.remove("holding"), 2600);
      speak(CATCH[Math.min(catches++, CATCH.length - 1)], 2400);
    }, 950);
  }

  // click Pip for a line, click five times quickly for a trick (on the pipeline slide: fetch)
  let taps = [];
  pip.addEventListener("click", e => {
    e.stopPropagation();
    if (slides[window.deck.cur]?.dataset.key === "The Pipeline") { throwBall(); return; }
    const now = performance.now();
    taps = taps.filter(t => now - t < 2000).concat(now);
    if (taps.length >= 5) { taps = []; mood("flip", 1100); speak("Woof! That trick means: star the repo.", 3600); return; }
    speak(EXTRA[Math.floor(Math.random() * EXTRA.length)], 3000);
    mood("happy", 900);
  });
  // P hides or shows Pip; typing "bash" gets a reply (only letters the deck does not use, so nothing else moves)
  let typed = "";
  addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.target.closest?.("input, textarea")) return;
    if (e.key.length === 1) typed = (typed + e.key.toLowerCase()).slice(-4);
    if (typed === "bash") { typed = ""; pip.classList.remove("off"); mood("happy", 2400); speak("bash? This is a Python house. Pip lives at 221B, try pip install treats.", 4800); return; }
    if (e.key === "p" || e.key === "P") localStorage.setItem(KEY, pip.classList.toggle("off") ? "0" : "1");
  });
})();
