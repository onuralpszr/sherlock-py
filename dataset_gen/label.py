"""Auto-label generated images for YOLO with SAM 3 text prompts (open-vocabulary detection + masks).

The MOSS layout boxes in meta.jsonl are only hints and the generator often adds or drops objects, so every image is
queried for all 18 classes. Each class has one or more short noun-phrase prompts; their detections are merged, then:
  * same-class duplicates are removed (NMS + "box inside a bigger box of the same class"),
  * look-alike pairs are resolved: a ceramic that is mostly cobalt/turquoise on white is stolen_cini, otherwise vase;
    case_file vs letter keep the higher score,
  * accessories (hat, glasses, suspect_mask, wristwatch) are kept even when they sit inside a person box.
Ceramics that are neither clearly cini nor clearly plain also go to the VLM. Boxes between --low and --keep are written to <run>/review.jsonl for the VLM check (vlm_verify.py), boxes above
--keep go straight into the labels.

Usage: python label.py runs/dgx1 [--sam sam3.pt]
Writes <run>/labels/*.txt, <run>/label.jsonl (all detections with scores) and <run>/review.jsonl.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

CLASSES = ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
           "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"]

# prompt -> class id. Short noun phrases work best with SAM 3.
PROMPTS = {
    "person": 0,
    "hat": 1, "cap": 1,
    "eyeglasses": 2, "sunglasses": 2,
    "face mask": 3, "balaclava": 3, "masquerade mask": 3,
    "wristwatch": 4, "smartwatch": 4,
    "mobile phone": 5,
    "umbrella": 6,
    "magnifying glass": 7,
    "yellow evidence marker": 8, "yellow numbered tent card": 8, "yellow sign with a number": 8,
    "blue and white patterned ceramic": 9, "decorated ceramic plate": 9,
    "vase": 10,
    "framed picture": 11, "painting": 11,
    "safe": 12, "wall safe": 12, "keypad safe": 12,
    "file folder": 13, "binder": 13,
    "envelope": 14, "paper letter": 14, "handwritten note": 14,
    "footprint": 15, "shoe print": 15,
    "fingerprint": 16,
    "key": 17,
}
# per-class score floors on top of --low: generic prompts like "painting" or "key" fire more on look-alikes
MIN_SCORE = {11: 0.35, 17: 0.3, 15: 0.3}
ACCESSORIES = {1, 2, 3, 4}
# smallest box side as a fraction of the image short side: SAM 3 reads printed characters as "letters"
MIN_SIDE = {14: 0.04, 13: 0.04}
# classes that SAM 3 confuses with everyday look-alikes need a higher score to skip the VLM check
KEEP = {5: 0.85, 17: 0.85, 10: 0.8, 1: 0.7, 12: 0.7, 13: 0.75, 15: 0.7, 16: 0.7, 11: 0.6, 3: 0.7, 8: 0.85, 14: 0.8, 2: 0.7}


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)


def inside(a, b):
    """Fraction of box a's area that lies inside box b."""
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return ix * iy / ((a[2] - a[0]) * (a[3] - a[1]) + 1e-9)


def cini_score(rgb, mask):
    """Share of the masked pixels that are cobalt / turquoise or near-white: high for Kutahya cini, low for plain vases."""
    px = rgb[mask].astype(np.float32) / 255.0
    if len(px) < 50:
        return 0.0, 0.0
    mx, mn = px.max(1), px.min(1)
    sat = (mx - mn) / (mx + 1e-6)
    r, g, b = px[:, 0], px[:, 1], px[:, 2]
    blue = (b > r + 0.08) & (sat > 0.3)
    white = (mn > 0.72) & (sat < 0.18)
    return float(blue.mean()), float(white.mean())


def dedupe(dets):
    dets.sort(key=lambda d: -d["score"])
    kept = []
    for d in dets:
        if any(k["cls"] == d["cls"] and (iou(d["box"], k["box"]) > 0.6 or max(inside(d["box"], k["box"]), inside(k["box"], d["box"])) > 0.85)
               for k in kept):
            continue
        kept.append(d)
    return kept


def resolve(dets, rgb):
    out = []
    for d in dets:
        if d["cls"] in (9, 10) and d.get("mask") is not None:
            blue, white = cini_score(rgb, d["mask"])
            d["blue"], d["white"] = round(blue, 3), round(white, 3)
            if blue >= 0.25:
                d["cls"] = 9
            elif blue < 0.08:
                d["cls"] = 10
            else:
                d["ceramic"] = True  # cini or plain vase: the VLM decides
        out.append(d)
    out = dedupe(out)
    # a box claimed by two object classes (not person/accessory pairs) keeps the higher score
    final = []
    for d in out:
        clash = next((k for k in final if k["cls"] != d["cls"] and iou(d["box"], k["box"]) > 0.75
                      and not ({d["cls"], k["cls"]} & ({0} | ACCESSORIES))), None)
        if clash is None:
            final.append(d)
    return final


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("runs", nargs="+")
    ap.add_argument("--sam", default=str(Path.home() / "Downloads/sam3.pt"))
    ap.add_argument("--low", type=float, default=0.25, help="detections below this are dropped")
    ap.add_argument("--keep", type=float, default=0.5, help="detections below this go to the VLM review list")
    ap.add_argument("--imgsz", type=int, default=1008, help="SAM 3 native size; small keys and watches need it")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--redo", action="store_true")
    args = ap.parse_args()

    from ultralytics.models.sam import SAM3SemanticPredictor
    pred = SAM3SemanticPredictor(overrides=dict(conf=args.low, task="segment", mode="predict", model=args.sam, imgsz=args.imgsz, half=True, save=False, verbose=False))
    prompts = list(PROMPTS)

    for run in map(Path, args.runs):
        (run / "labels").mkdir(exist_ok=True)
        recs = [json.loads(l) for l in (run / "meta.jsonl").read_text().splitlines() if l.strip()]
        done = set()
        if (run / "label.jsonl").exists() and not args.redo:
            done = {json.loads(l)["image"] for l in (run / "label.jsonl").read_text().splitlines() if l.strip()}
        if args.limit:
            recs = recs[:args.limit]
        log = (run / "label.jsonl").open("w" if args.redo else "a")
        rev = (run / "review.jsonl").open("w" if args.redo else "a")
        for n, rec in enumerate(recs):
            if rec["image"] in done:
                continue
            path = run / "images" / rec["image"]
            im = Image.open(path).convert("RGB")
            rgb = np.asarray(im)
            W, H = im.size
            pred.set_image(str(path))
            res = pred(text=prompts)[0]
            dets = []
            if res.boxes is not None and len(res.boxes):
                boxes = res.boxes.xyxy.cpu().numpy()
                scores = res.boxes.conf.cpu().numpy()
                pcls = res.boxes.cls.cpu().numpy().astype(int)
                masks = res.masks.data.cpu().numpy() > 0.5 if res.masks is not None else None
                for j, (b, s, p) in enumerate(zip(boxes, scores, pcls)):
                    c = PROMPTS[prompts[p]]
                    if s < max(args.low, MIN_SCORE.get(c, 0)):
                        continue
                    m = None
                    if masks is not None and c in (9, 10):
                        m = masks[j]
                        if m.shape != (H, W):
                            m = np.asarray(Image.fromarray(m.astype(np.uint8) * 255).resize((W, H))) > 127
                    x0, y0, x1, y1 = [float(v) for v in b]
                    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
                    if x1 - x0 < 3 or y1 - y0 < 3 or min(x1 - x0, y1 - y0) < MIN_SIDE.get(c, 0) * min(W, H):
                        continue
                    dets.append({"cls": c, "score": float(s), "box": [x0, y0, x1, y1], "prompt": prompts[p], "mask": m})
            dets = resolve(dets, rgb)
            rows, review = [], []
            for d in dets:
                d.pop("mask", None)
                if d["score"] >= KEEP.get(d["cls"], args.keep) and not d.get("ceramic"):
                    x0, y0, x1, y1 = d["box"]
                    rows.append(f"{d['cls']} {(x0 + x1) / 2 / W:.6f} {(y0 + y1) / 2 / H:.6f} {(x1 - x0) / W:.6f} {(y1 - y0) / H:.6f}\n")
                else:
                    review.append(d)
            (run / "labels" / f"{Path(rec['image']).stem}.txt").write_text("".join(rows))
            for d in review:
                rev.write(json.dumps({"image": rec["image"], **{k: (round(v, 3) if isinstance(v, float) else v) for k, v in d.items()},
                                      "box": [round(v, 1) for v in d["box"]]}) + "\n")
            log.write(json.dumps({"image": rec["image"], "kind": rec["kind"], "w": W, "h": H,
                                  "dets": [{**d, "box": [round(v, 1) for v in d["box"]], "score": round(d["score"], 3)} for d in dets]}) + "\n")
            log.flush(); rev.flush()
            print(f"{n} {rec['image']} {rec['kind']:8s} kept {len(rows)} review {len(review)} :: " +
                  ", ".join(f"{CLASSES[d['cls']]}:{d['score']:.2f}" for d in dets), flush=True)


if __name__ == "__main__":
    main()
