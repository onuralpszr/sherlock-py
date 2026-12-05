/* English and Turkish for the deck and the field kit.
   The pages are written in English. Every block of text is looked up by its English HTML in window.TR (js/i18n-tr.js)
   and swapped; text made by scripts goes through t("English"). The switch: the EN/TR button, the T key on the deck
   (not on the plot twist slide, where T is the tile switch), or ?lang=tr / ?lang=en. The choice is remembered.
   Changing language stamps a wax seal and the slide on screen decodes itself, letter by letter, into the new language. */
"use strict";
(() => {
  const html = document.documentElement;
  const KEY = "sherlock-lang";
  const Q = new URLSearchParams(location.search);
  const norm = s => s.replace(/\s+/g, " ").trim();
  const asked = Q.get("lang");
  let lang = asked === "tr" || asked === "en" ? asked : localStorage.getItem(KEY) || ((navigator.language || "").toLowerCase().startsWith("tr") ? "tr" : "en");
  html.lang = lang;

  // text from scripts: t("{n} clues", { n: 3 })
  window.t = (en, vars) => {
    let s = lang === "tr" && window.TR?.[en] || en;
    if (vars) for (const k in vars) s = s.split(`{${k}}`).join(vars[k]);
    return s;
  };
  window.i18n = { get lang() { return lang; }, set, toggle: () => set(lang === "tr" ? "en" : "tr", true) };

  // the slides keep their English title as a key (Pip and the scripts use it), the shown title follows the language
  document.querySelectorAll(".slide[data-title]").forEach(s => { s.dataset.key = s.dataset.title; });

  const INLINE = new Set(["EM", "B", "I", "STRONG", "SPAN", "CODE", "A", "SMALL", "BR", "SUP", "SUB", "MARK", "KBD", "U", "Q", "ABBR"]);
  const SKIP = "script, style, svg, canvas, .code, [data-noi18n], #overview, #pip, #fpip, #chips, #evlog, #clues, #closed-clues, .langsw, #toast, #status, #stamp";
  const hasText = el => [...el.childNodes].some(c => c.nodeType === 3 && c.nodeValue.trim());
  function blocks(root) {
    const out = new Set();
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (!n.nodeValue.trim()) continue;
      let p = n.parentElement;
      if (!p || p.closest(SKIP)) continue;
      while (INLINE.has(p.tagName) && p.parentElement && (INLINE.has(p.parentElement.tagName) || hasText(p.parentElement))) p = p.parentElement;
      out.add(p);
    }
    const all = [...out];
    return all.filter(b => !all.some(o => o !== b && o.contains(b)));
  }
  window.i18n.blocks = () => blocks(document.body).map(b => norm(b.innerHTML));  // for the translation list

  const orig = new Map();  // element -> its English HTML
  // elements with an id or a control inside a block are moved over, not rebuilt: scripts keep their references and values
  function swap(el, markup) {
    const keep = new Map([...el.querySelectorAll("[id], input, select, output")].map((k, i) => [k.id || k.tagName + i, k]));
    el.innerHTML = markup;
    [...el.querySelectorAll("[id], input, select, output")].forEach((k, i) => { const o = keep.get(k.id || k.tagName + i); if (o) k.replaceWith(o); });
  }
  function apply() {
    if (lang === "tr" && window.TR) {
      for (const el of blocks(document.body)) {
        const en = orig.get(el) ?? norm(el.innerHTML), tr = window.TR[en];
        if (!tr) continue;
        orig.set(el, en); swap(el, tr);
      }
    } else {
      for (const [el, en] of orig) if (el.isConnected) swap(el, en);
    }
    document.querySelectorAll(".slide[data-key]").forEach(s => { s.dataset.title = t(s.dataset.key); });
    html.lang = lang;
    document.querySelectorAll(".langsw").forEach(b => b.classList.toggle("tr", lang === "tr"));
    document.dispatchEvent(new CustomEvent("langchange", { detail: lang }));
  }

  // the effect: a seal, and the text on screen decoding from cipher letters
  const GLYPHS = "ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ", glyphs = "abcçdefgğhıijklmnoöprsştuüvyz";
  function decode(root) {
    if (html.classList.contains("static") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const nodes = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (!n.nodeValue.trim() || n.parentElement.closest("script, style, .code, canvas")) continue;
      nodes.push({ n, final: n.nodeValue, at: [...n.nodeValue].map(() => Math.random() * .8) });
    }
    if (nodes.length > 1500) return;
    const t0 = performance.now(), D = 900;
    const frame = now => {
      const p = Math.min(1, (now - t0) / D);
      for (const o of nodes) {
        if (!o.n.isConnected) continue;
        o.n.nodeValue = p >= 1 ? o.final : [...o.final].map((c, i) => {
          if (p >= o.at[i] + .2 || !/[\p{L}\p{N}]/u.test(c)) return c;
          const g = c === c.toLowerCase() ? glyphs : GLYPHS;
          return g[(Math.random() * g.length) | 0];
        }).join("");
      }
      if (p < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  function seal(to) {
    if (html.classList.contains("static")) return;
    document.getElementById("lang-seal")?.remove();
    const s = document.createElement("div");
    s.id = "lang-seal";
    s.innerHTML = `<div class="ink"></div><div class="wax"><b>${to === "tr" ? "TR" : "EN"}</b><span>${to === "tr" ? "TÜRKÇE" : "ENGLISH"}</span></div>`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1500);
  }
  function set(to, fx) {
    if (to === lang) return;
    lang = to;
    try { localStorage.setItem(KEY, lang); } catch { }
    apply();
    if (fx) {
      seal(lang);
      decode(document.querySelector(".slide.active") || document.querySelector(".sheet.on .card") || document.body);
      document.querySelectorAll("#mpanel, #hud, #casebook").forEach(decode);
    }
  }

  // the switch
  function button() {
    const b = document.createElement("button");
    b.className = "langsw"; b.type = "button"; b.setAttribute("aria-label", "English / Türkçe");
    b.innerHTML = `<span>EN</span><i></i><span>TR</span>`;
    b.classList.toggle("tr", lang === "tr");
    b.addEventListener("click", e => { e.stopPropagation(); window.i18n.toggle(); });
    return b;
  }
  addEventListener("keydown", e => {
    if (e.key !== "t" && e.key !== "T" || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, textarea")) return;
    if (!document.getElementById("stage")) return;
    if (document.querySelector(".slide.active")?.dataset.hook === "twist") return;
    window.i18n.toggle();
  });
  document.addEventListener("DOMContentLoaded", () => {
    const where = document.getElementById("mtop") || document.getElementById("intro-lang") || document.body;
    where.appendChild(button());
    const sb = document.getElementById("set-lang");
    if (sb) sb.appendChild(button());
    apply();
  });
})();
