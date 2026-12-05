/* YOLO Holmes: turns detections into deductions. No language model, just rules over what YOLO sees and where:
   a hat on a head, a key beside a safe, a magnifier in a hand, hands raised in the pose keypoints.
   Holmes.deduce(boxes, keypoints) returns sentences, the most telling first. Boxes are {name, x1, y1, x2, y2, conf};
   without coordinates (the field kit casebook) every "where" test simply passes. */
"use strict";
window.Holmes = (() => {
  const geo = b => b && b.x2 !== undefined;
  const cx = b => (b.x1 + b.x2) / 2, cy = b => (b.y1 + b.y2) / 2, size = b => Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
  const near = (a, b) => !geo(a) || !geo(b) || Math.hypot(cx(a) - cx(b), cy(a) - cy(b)) < (size(a) + size(b)) * 0.75;
  const within = (o, p, top = 0, bottom = 1) => !geo(o) || !geo(p) ||
    (cx(o) > p.x1 && cx(o) < p.x2 && cy(o) > p.y1 + (p.y2 - p.y1) * top - (o.y2 - o.y1) * .5 && cy(o) < p.y1 + (p.y2 - p.y1) * bottom);
  const handOf = (o, p, kps) => {  // in a hand: next to a wrist keypoint if pose ran, else inside the person's middle
    const ws = (kps || []).flatMap(k => [k.points?.[9], k.points?.[10]]).filter(q => q && q[2] > .4);
    if (ws.length && geo(o)) return ws.some(q => Math.hypot(q[0] - cx(o), q[1] - cy(o)) < size(o) * .9);
    return within(o, p, .25, .85);
  };
  const salt = Math.floor(Math.random() * 1000);
  const pick = a => a[salt % a.length];  // one choice per visit, so a caption does not flicker between two lines

  function deduce(boxes, kps) {
    const by = {};
    for (const b of boxes) (by[b.name] ||= []).push(b);
    const one = n => by[n]?.[0], count = n => by[n]?.length || 0;
    const people = by.person || [], P = people[0];
    const anyPerson = (o, test) => !people.length ? false : people.some(p => test(o, p));
    const out = [];
    const add = (score, text, vars) => out.push({ score, text: window.t ? window.t(text, vars) : text });

    // the body: hands raised over the head
    const up = (kps || []).some(k => { const p = k.points || []; const nose = p[0], l = p[9], r = p[10];
      return nose?.[2] > .4 && l?.[2] > .4 && r?.[2] > .4 && l[1] < nose[1] && r[1] < nose[1]; });
    if (up) add(10, pick(["Both hands up. A confession, or a question for the speaker?", "Hands raised. Nobody move: the detective is watching."]));

    // the person and what they wear
    const mask = one("suspect_mask"), hat = one("hat"), glasses = one("glasses");
    if (mask && anyPerson(mask, (m, p) => within(m, p, 0, .4))) add(9, "A mask, on a face, in a museum, at night. I would call that a confession.");
    else if (mask) add(6, "A mask, left behind. The thief no longer needed it. Why?");
    if (hat && glasses && P && within(hat, P, 0, .3)) add(8, "Hat low, glasses on: a disguise. Someone here does not want to be recognised.");
    else if (hat && P && within(hat, P, 0, .3)) add(5, pick(["A hat, worn indoors. Either you are leaving soon, or you have something to hide.", "The hat stays on. A Londoner, then: it is always about to rain."]));

    // things in hands
    const glass = one("magnifying_glass"), phone = one("phone"), umb = one("umbrella"), watch = one("wristwatch");
    if (glass && anyPerson(glass, (o, p) => handOf(o, p, kps))) add(8, "You hold a magnifying glass. Either a detective, or a very good impression of one.");
    else if (glass) add(4, "A magnifying glass on the scene. A rival detective? I don't like competition.");
    if (phone && anyPerson(phone, (o, p) => handOf(o, p, kps))) add(6, "A phone in hand. Our 2.4 million parameter detective would fit inside it.");
    if (umb && P) add(6, "An umbrella, and you are dry. You came in some time ago, or you came by carriage.");
    else if (umb) add(3, "An umbrella with no owner. Someone left in a hurry.");
    if (watch) add(4, "A wristwatch. You care about time. So did the thief: the safe was opened at 20:47.");

    // the room
    const key = one("tiny_key"), safe = one("safe");
    if (key && safe && near(key, safe)) add(10, "The tiny key lies beside the safe. Either the thief was careless, or wants us to believe so.");
    else if (key) add(8, "A tiny key. Small enough to hide in a glove. Now find the lock it fits.");
    else if (safe) add(5, "The safe. Opened without force: whoever did this had the key.");
    if (one("stolen_cini")) add(10, "The çini! Hand-painted Kütahya blue. Then it was never taken far. The thief is still close.");
    const fp = count("footprint"), fg = count("fingerprint");
    if (fp && fg) add(8, "Prints at both ends: the thief walked in and touched something. Careless, for a professional.");
    else if (fp > 1) add(7, "{n} footprints, all one way. They came in. Did they ever leave?", { n: fp });
    else if (fp) add(5, "A single footprint. The thief walked on tiptoe, mostly.");
    else if (fg) add(6, "A fingerprint. No gloves. An amateur, or someone who belongs here.");
    const mk = count("evidence_marker");
    if (mk > 1) add(4, "{n} evidence markers. The police were here before us, and saw less.", { n: mk });
    if (one("letter") && one("case_file")) add(7, "A letter and a case file, side by side. Read both twice: the answer is in the gap between them.");
    else if (one("letter")) add(5, "A letter. Thieves love to explain themselves.");
    else if (one("case_file")) add(4, "A case file. Someone has been keeping notes on this museum.");
    const vase = one("vase"), pic = one("framed_picture");
    if (vase || pic) add(3, vase ? "The vase is untouched. The thief knew exactly what to take." : "The picture is untouched. The thief knew exactly what to take.");

    // people
    if (people.length > 1) add(6, "{n} people. One of you knows more than you are saying.", { n: people.length });
    else if (P && boxes.length === 1) add(2, pick(["One person, no props. Either innocent, or very well prepared.", "Nothing in your hands, nothing on your head. Suspiciously clean."]));
    if (!boxes.length) add(0, pick(["Nothing yet. It is a capital mistake to theorise before one has data.", "Silence. Even the data is hiding."]));

    return out.sort((a, b) => b.score - a.score).map(o => o.text);
  }
  return { deduce };
})();
