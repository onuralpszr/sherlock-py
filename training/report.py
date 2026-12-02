"""Collect a finished training run for the slides: test metrics, plots, the browser model and the demo images.

Train with the Ultralytics CLI first (see training/sherlock.yaml), then:
  python training/report.py sherlock-py/sherlock-yolo26n --dataset dataset

Writes training/results/<name>/:
  metrics.json      val and test mAP50, mAP50-95, precision, recall and per-class AP (the CLI prints these, this saves them)
  *.png, results.csv  training curves, confusion matrices, PR curves from the run
  <name>.onnx/.pt   the weights and browser export
  demo_picks.json   images for the live slides:
                    twist     wide scenes where tiny_key is missed at 640 on the whole image but found with tiling,
                              using the same tiling as slides/js/live.js (640 px tiles, 20% overlap, plus the whole image, then NMS)
                    evidence  val/test scenes where the model finds many different clues with high confidence
                    cctv      wide CCTV-style scenes for the simulated CCTV feed
"""
import argparse
import json
import math
import shutil
from pathlib import Path

from PIL import Image
from ultralytics import YOLO
from ultralytics.utils import YAML

HERE = Path(__file__).resolve().parent
PLOTS = ["results.csv", "results.png", "confusion_matrix.png", "confusion_matrix_normalized.png", "BoxPR_curve.png", "BoxF1_curve.png", "labels.jpg", "args.yaml"]


def evaluate(model, data, split):
    m = model.val(data=data, split=split, plots=False, verbose=False)
    per = {m.names[int(c)]: {"ap50": round(float(m.box.all_ap[j, 0]), 4), "ap": round(float(m.box.all_ap[j].mean()), 4),
                             "p": round(float(m.box.p[j]), 4), "r": round(float(m.box.r[j]), 4)}
           for j, c in enumerate(m.box.ap_class_index)}
    return {"map50": round(float(m.box.map50), 4), "map": round(float(m.box.map), 4), "p": round(float(m.box.mp), 4),
            "r": round(float(m.box.mr), 4), "per_class": per, "speed_ms": {k: round(v, 2) for k, v in m.speed.items()}}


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


def demo_picks(model, ds, conf):
    key = next(i for i, n in model.names.items() if n == "tiny_key")
    meta = [json.loads(l) for l in (ds / "meta.jsonl").read_text().splitlines()]
    path = lambda m: ds / "images" / m["split"] / f"{m['name']}.jpg"

    twist = []
    for m in [m for m in meta if m["kind"] == "small"]:
        im = Image.open(path(m)).convert("RGB")
        std = boxes_of(model(im, conf=conf, verbose=False)[0])
        til = tiled(model, im, conf)
        n_std, n_til = sum(b[4] == key for b in std), sum(b[4] == key for b in til)
        if n_til > n_std:
            twist.append({"name": m["name"], "split": m["split"], "std_keys": n_std, "tiled_keys": n_til,
                          "best_key_conf": max(b[5] for b in til if b[4] == key), "held_out": m["split"] != "train",
                          "n_shown": sum(b[4] == key or b[5] >= 0.5 for b in til)})
    # the most convincing reveal first (no key at 640, a confident key with tiles); busy scenes bury the key on stage
    twist.sort(key=lambda t: (t["std_keys"] > 0, t["n_shown"] > 25, not t["held_out"], -t["best_key_conf"]))

    evidence = []
    for m in meta:
        if m["split"] == "train" or m["kind"] == "negative":
            continue
        r = model(str(path(m)), conf=0.4, verbose=False)[0]
        evidence.append({"name": m["name"], "split": m["split"], "kind": m["kind"], "n_classes": len({int(c) for c in r.boxes.cls.tolist()}),
                         "n": len(r.boxes), "mean_conf": round(float(r.boxes.conf.mean()) if len(r.boxes) else 0, 3), "landscape": m["w"] > m["h"]})
    evidence.sort(key=lambda e: (not e["landscape"], -e["n_classes"], -e["mean_conf"]))  # the demo viewer is 16:9
    cctv = [m["name"] for m in meta if m["kind"] in ("cctv", "room") and m["w"] > m["h"]][:40]
    return {"twist": twist[:12], "evidence": evidence[:40], "cctv": cctv}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("run", help="project/name of the run, e.g. sherlock-py/sherlock-yolo26n, or the folder yolo train printed")
    ap.add_argument("--dataset", default="dataset")
    ap.add_argument("--conf", type=float, default=0.3, help="threshold for the tiny-key search")
    args = ap.parse_args()

    run, ds = Path(args.run), Path(args.dataset)
    if not run.exists():  # a relative project lands in the Ultralytics runs_dir, e.g. runs/detect/sherlock-py/<name>
        from ultralytics.utils import SETTINGS
        run = Path(SETTINGS["runs_dir"]) / "detect" / args.run
    best = run / "weights" / "best.pt"
    out = HERE / "results" / run.name
    out.mkdir(parents=True, exist_ok=True)
    model = YOLO(best)
    data = str(ds / "data.yaml")

    cfg = YAML.load(run / "args.yaml")  # what yolo train was run with
    metrics = {"run": run.name, "model": Path(str(cfg["model"])).name, "epochs": cfg["epochs"], "imgsz": cfg["imgsz"],
               "val": evaluate(model, data, "val"), "test": evaluate(model, data, "test")}
    for f in PLOTS:
        if (run / f).exists():
            shutil.copy(run / f, out / f)
    onnx = best.with_suffix(".onnx")
    if not onnx.exists():  # normally made by `yolo export`
        onnx = Path(model.export(format="onnx", simplify=True))
    shutil.copy(onnx, out / f"{run.name}.onnx")
    shutil.copy(best, out / f"{run.name}.pt")
    metrics["onnx_mb"] = round(onnx.stat().st_size / 2**20, 2)
    metrics["params"] = sum(p.numel() for p in model.model.parameters())
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2))

    picks = demo_picks(model, ds, args.conf)
    (out / "demo_picks.json").write_text(json.dumps(picks, indent=1))
    print(json.dumps({s: {k: metrics[s][k] for k in ("map50", "map", "p", "r")} for s in ("val", "test")}, indent=1))
    print(f"onnx {metrics['onnx_mb']} MB, twist candidates {len(picks['twist'])}, evidence {len(picks['evidence'])} -> {out}")


if __name__ == "__main__":
    main()
