"""Train the Sherlock.py detector, evaluate it, and export it for the browser.

Usage:
  ULTRALYTICS_API_KEY=... python train.py --data ../dataset/data.yaml --model yolo26n.pt --epochs 120 --name sherlock-yolo26n
With ULTRALYTICS_API_KEY set, metrics stream live to Ultralytics Platform under --project.

After training it writes training/results/<name>/:
  metrics.json         val + test mAP50, mAP50-95, precision, recall, per-class AP, speed, model size
  results.csv, *.png   training curves, confusion matrices, PR curves copied from the run
  <name>.onnx          browser export (opset, imgsz and class names stored in the ONNX metadata)
"""
import argparse
import ast
import json
import shutil
from pathlib import Path

from ultralytics import YOLO

HERE = Path(__file__).resolve().parent


def evaluate(model, data, split, imgsz, batch):
    m = model.val(data=data, split=split, imgsz=imgsz, batch=batch, plots=split == "val", verbose=False)
    names = m.names
    ap50 = m.box.all_ap[:, 0] if len(m.box.all_ap) else []
    per = {}
    for j, c in enumerate(m.box.ap_class_index):
        per[names[int(c)]] = {"ap50": round(float(ap50[j]), 4), "ap": round(float(m.box.all_ap[j].mean()), 4),
                              "p": round(float(m.box.p[j]), 4), "r": round(float(m.box.r[j]), 4)}
    return {"map50": round(float(m.box.map50), 4), "map": round(float(m.box.map), 4), "p": round(float(m.box.mp), 4), "r": round(float(m.box.mr), 4),
            "per_class": per, "speed_ms": {k: round(v, 2) for k, v in m.speed.items()}, "save_dir": str(m.save_dir)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(HERE.parent / "dataset/data.yaml"))
    ap.add_argument("--model", default="yolo26n.pt", help="n and s are the sizes that stay real-time on WebGPU")
    ap.add_argument("--epochs", type=int, default=120)
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--project", default="sherlock-py", help="also the Ultralytics Platform project when ULTRALYTICS_API_KEY is set")
    ap.add_argument("--name", default="sherlock-yolo26n")
    ap.add_argument("--hyp", nargs="*", default=[], help="extra train() overrides as key=value")
    ap.add_argument("--skip-train", action="store_true", help="only evaluate and export an existing run")
    args = ap.parse_args()

    hyp = {}
    for h in args.hyp:
        k, v = h.split("=", 1)
        try:
            hyp[k] = ast.literal_eval(v)
        except (ValueError, SyntaxError):
            hyp[k] = v

    if not args.skip_train:
        model = YOLO(args.model)
        # small objects matter (tiny_key, wristwatch, fingerprint): keep mosaic, no mixup; close_mosaic for the last epochs
        train_args = dict(data=args.data, epochs=args.epochs, imgsz=args.imgsz, batch=args.batch, project=args.project, name=args.name,
                          exist_ok=True, patience=40, cos_lr=True, close_mosaic=15, degrees=5.0, hsv_v=0.5, scale=0.6, fliplr=0.5, workers=8, plots=True)
        train_args.update(hyp)
        model.train(**train_args)
        best = Path(model.trainer.best)
    else:
        best = Path(args.project) / args.name / "weights/best.pt"
    run_dir = best.parent.parent

    out = HERE / "results" / args.name
    out.mkdir(parents=True, exist_ok=True)
    model = YOLO(best)
    metrics = {"model": args.model, "epochs": args.epochs, "imgsz": args.imgsz, "data": args.data,
               "val": evaluate(model, args.data, "val", args.imgsz, args.batch), "test": evaluate(model, args.data, "test", args.imgsz, args.batch)}
    for f in ["results.csv", "results.png", "confusion_matrix.png", "confusion_matrix_normalized.png", "BoxPR_curve.png", "BoxF1_curve.png", "labels.jpg", "args.yaml"]:
        for src in (run_dir / f, Path(metrics["val"]["save_dir"]) / f):
            if src.exists():
                shutil.copy(src, out / f)
                break
    onnx = Path(model.export(format="onnx", imgsz=args.imgsz, simplify=True, dynamic=False))
    shutil.copy(onnx, out / f"{args.name}.onnx")
    shutil.copy(best, out / f"{args.name}.pt")
    metrics["onnx_mb"] = round(onnx.stat().st_size / 2**20, 2)
    metrics["params"] = sum(p.numel() for p in model.model.parameters())
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(json.dumps({k: metrics[k] for k in ("onnx_mb", "params")} | {s: {k: metrics[s][k] for k in ("map50", "map", "p", "r")} for s in ("val", "test")}, indent=1))


if __name__ == "__main__":
    main()
