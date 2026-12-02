"""Pick the images the live slides use, with the trained model, so the demo is reliable on stage.

  twist     wide scenes (val/test) where tiny_key is missed at 640 on the whole image but found with tiling,
            using the same tiling as slides/js/live.js (640 px tiles, 20% overlap, plus the whole image, then NMS)
  evidence  val/test scenes where the model finds many different clues with high confidence
  cctv      wide CCTV-style scenes for the simulated CCTV feed

Usage: python select_demo.py --weights results/sherlock-yolo26n/sherlock-yolo26n.pt --dataset ../dataset
Writes results/<name>/demo_picks.json.
"""
import argparse
import json
import math
from pathlib import Path

from PIL import Image
from ultralytics import YOLO

HERE = Path(__file__).resolve().parent


def tiles(W, H, tile=640, ov=0.2):
    cols = max(1, math.ceil((W - tile * ov) / (tile * (1 - ov))))
    rows = max(1, math.ceil((H - tile * ov) / (tile * (1 - ov))))
    tw, th = min(W, W / (cols - (cols - 1) * ov)), min(H, H / (rows - (rows - 1) * ov))
    return [(round(c * (W - tw) / max(1, cols - 1)), round(r * (H - th) / max(1, rows - 1)), round(tw), round(th)) for r in range(rows) for c in range(cols)]


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def boxes_of(r, dx=0, dy=0):
    return [(float(b[0]) + dx, float(b[1]) + dy, float(b[2]) + dx, float(b[3]) + dy, int(c), float(s))
            for b, c, s in zip(r.boxes.xyxy.tolist(), r.boxes.cls.tolist(), r.boxes.conf.tolist())]


def tiled(model, im, conf):
    W, H = im.size
    out = boxes_of(model(im, conf=conf, verbose=False)[0])
    for x, y, w, h in tiles(W, H):
        out += boxes_of(model(im.crop((x, y, x + w, y + h)), conf=conf, verbose=False)[0], x, y)
    out.sort(key=lambda b: -b[5])
    kept = []
    for b in out:
        if not any(k[4] == b[4] and iou(k, b) > 0.5 for k in kept):
            kept.append(b)
    return kept


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--dataset", default=str(HERE.parent / "dataset"))
    ap.add_argument("--conf", type=float, default=0.3)
    args = ap.parse_args()

    model = YOLO(args.weights)
    names = model.names
    key = next(i for i, n in names.items() if n == "tiny_key")
    ds = Path(args.dataset)
    meta = [json.loads(l) for l in (ds / "meta.jsonl").read_text().splitlines()]
    path = lambda m: ds / "images" / m["split"] / f"{m['name']}.jpg"
    held = [m for m in meta if m["split"] in ("val", "test")]

    twist = []
    for m in [m for m in meta if m["kind"] == "small"]:
        im = Image.open(path(m)).convert("RGB")
        std = boxes_of(model(im, conf=args.conf, verbose=False)[0])
        til = tiled(model, im, args.conf)
        n_std, n_til = sum(b[4] == key for b in std), sum(b[4] == key for b in til)
        if n_til > n_std:
            twist.append({"name": m["name"], "split": m["split"], "std_keys": n_std, "tiled_keys": n_til,
                          "best_key_conf": max(b[5] for b in til if b[4] == key), "held_out": m["split"] != "train",
                          "n_shown": sum(b[4] == key or b[5] >= 0.5 for b in til)})
    # the most convincing reveal first (no key at 640, a confident key with tiles), held-out images before train
    # busy scenes (dozens of boxes) bury the key on stage, so calm ones go first
    twist.sort(key=lambda t: (t["std_keys"] > 0, t["n_shown"] > 25, not t["held_out"], -t["best_key_conf"]))

    evidence = []
    for m in held:
        if m["kind"] == "negative":
            continue
        r = model(str(path(m)), conf=0.4, verbose=False)[0]
        cls = {int(c) for c in r.boxes.cls.tolist()}
        evidence.append({"name": m["name"], "split": m["split"], "kind": m["kind"], "n_classes": len(cls), "n": len(r.boxes),
                         "mean_conf": round(float(r.boxes.conf.mean()) if len(r.boxes) else 0, 3), "landscape": m["w"] > m["h"]})
    # landscape first: the demo viewer is 16:9
    evidence.sort(key=lambda e: (not e["landscape"], -e["n_classes"], -e["mean_conf"]))
    cctv = [m["name"] for m in meta if m["kind"] in ("cctv", "room") and m["w"] > m["h"]][:40]

    picks = {"twist": twist[:12], "evidence": evidence[:40], "cctv": cctv}
    out = Path(args.weights).parent / "demo_picks.json"
    out.write_text(json.dumps(picks, indent=1))
    print(f"twist candidates {len(twist)} (held-out {sum(t['held_out'] for t in twist)}), evidence {len(evidence)}, cctv {len(cctv)} -> {out}")


if __name__ == "__main__":
    main()
