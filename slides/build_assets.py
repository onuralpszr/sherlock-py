"""Build the deck's data-driven content from the dataset and the training run.

Usage (from the repo root, after dataset_gen/export.py, yolo train and training/report.py):
  python slides/build_assets.py --dataset dataset --results training/results/sherlock-yolo26n --runs dataset_gen/runs/dgx1 dataset_gen/runs/dgx2
Writes slides/js/data.js and slides/img/**, and copies the ONNX model to slides/models/.
"""
import argparse
import csv
import io
import json
import random
import shutil
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
CLASSES = ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
           "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"]
COCO_OVERLAP = [0, 5, 6, 10]  # person, cell phone, umbrella, vase
KIND_LABELS = [("closeup", "Close-ups"), ("desk", "Desks from above"), ("person", "People & accessories"), ("room", "Crime scenes"),
               ("cctv", "CCTV angles"), ("small", "Tiny objects"), ("negative", "Hard negatives")]
LINKS = {
    "docs": "https://docs.ultralytics.com/tasks?utm_source=linkedin&utm_medium=social&utm_campaign=employee-advocacy&utm_content=onuralp+sezer",
    "repo": "https://github.com/onuralpszr/sherlock-py",
    "profile": "https://gravatar.com/onuralpsezer",
    "github": "https://github.com/onuralpszr",
    "kit": "https://sherlock-py.onuralpsezer.com/detective.html",  # the phone game, for the audience
}
WHAT = {0: "a person", 1: "a hat", 2: "glasses", 3: "a mask", 4: "a watch", 5: "a phone", 6: "an umbrella", 7: "a magnifying glass",
        8: "an evidence marker", 9: "a cini", 10: "a vase", 11: "a framed picture", 12: "a safe", 13: "a case file", 14: "a letter",
        15: "a footprint", 16: "a fingerprint", 17: "a key"}


def rel(p):
    return p.relative_to(HERE).as_posix()


def save(im, path, max_side=None, quality=86):
    path.parent.mkdir(parents=True, exist_ok=True)
    im = im.convert("RGB")
    if max_side:
        im.thumbnail((max_side, max_side))
    im.save(path, quality=quality)
    return rel(path)


def labels(ds, m):
    p = ds / "labels" / m["split"] / f"{m['name']}.txt"
    return [(int(a), *map(float, b)) for a, *b in (l.split() for l in p.read_text().splitlines() if l.strip())]


def img_path(ds, m):
    return ds / "images" / m["split"] / f"{m['name']}.jpg"


def cover(im, w, h):
    s = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)))
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))


def qr_svg(url):
    import qrcode
    import qrcode.image.svg
    img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf)
    s = buf.getvalue().decode()
    s = s[s.index("<svg"):]
    return s.replace('fill="#000000"', 'fill="#2a2118"')


def vlm_crop(run, r):
    im = Image.open(run / "images" / r["image"]).convert("RGB")
    x0, y0, x1, y1 = r["box"]
    side = max(max(x1 - x0, y1 - y0) * 1.7, 160)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    c = (max(0, cx - side / 2), max(0, cy - side / 2), min(im.width, cx + side / 2), min(im.height, cy + side / 2))
    out = im.crop(c)
    ImageDraw.Draw(out).rectangle([x0 - c[0], y0 - c[1], x1 - c[0], y1 - c[1]], outline="red", width=max(2, round(side / 120)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", default="dataset")
    ap.add_argument("--results", default="training/results/sherlock-yolo26n")
    ap.add_argument("--runs", nargs="*", default=[])
    ap.add_argument("--pose", default="", help="optional yolo26n-pose.onnx to copy into slides/models")
    ap.add_argument("--n-evidence", type=int, default=10)
    ap.add_argument("--n-twist", type=int, default=5)
    args = ap.parse_args()

    ds, res = Path(args.dataset), Path(args.results)
    rng = random.Random(7)
    img_dir = HERE / "img"
    if img_dir.exists():
        shutil.rmtree(img_dir)
    meta = [json.loads(l) for l in (ds / "meta.jsonl").read_text().splitlines()]
    report = json.loads((ds / "report.json").read_text())
    by_kind = {}
    for m in meta:
        by_kind.setdefault(m["kind"], []).append(m)
    D = {"classes": CLASSES, "coco": COCO_OVERLAP, "links": LINKS, "qr": {k: qr_svg(v) for k, v in LINKS.items()}}

    # ---- clue crops: a mid-sized, well-framed box of each class, preferring close-ups and desks
    D["clues"] = []
    for c in range(len(CLASSES)):
        best = None
        for m in sorted(meta, key=lambda m: m["kind"] not in ("closeup", "desk", "person")):
            if m["kind"] == "negative":
                continue
            for k, cx, cy, w, h in labels(ds, m):
                if k != c:
                    continue
                area = w * h * m["w"] * m["h"]
                score = min(area, 260 * 260) - (1e6 if (w > .8 or h > .9) else 0) + (5e4 if m["kind"] == "closeup" else 0) + rng.random() * 2e4
                if c == 0:  # people: a whole, upright figure from a portrait scene
                    score = (h if m["kind"] == "person" and .4 < h < .9 and w < .5 else -1) * 1e6
                if best is None or score > best[0]:
                    best = (score, m, cx, cy, w, h)
            if best and best[0] > 2e5:
                break
        if best is None:
            D["clues"].append(None)
            continue
        _, m, cx, cy, w, h = best
        im = Image.open(img_path(ds, m))
        W, H = im.size
        bw, bh = max(w * W * 1.35, 60), max(h * H * 1.35, 40)
        bw, bh = max(bw, bh * 1.4), max(bh, bw / 1.4)
        x0, y0 = max(0, cx * W - bw / 2), max(0, cy * H - bh / 2)
        crop = im.crop((x0, y0, min(W, x0 + bw), min(H, y0 + bh)))
        D["clues"].append(save(cover(crop, 360, 250), img_dir / "clues" / f"{c:02d}.jpg"))

    # ---- case photo: a crime scene with a cini and evidence markers
    def has(m, *cs):
        ls = {l[0] for l in labels(ds, m)}
        return all(c in ls for c in cs)
    cands = [m for m in by_kind.get("room", []) if has(m, 9, 8)] or [m for m in meta if has(m, 9)] or meta
    D["casePhoto"] = save(Image.open(img_path(ds, cands[0])), img_dir / "case.jpg", 1100)

    # ---- layout prompt example: planned boxes vs final labels
    cands = [m for m in meta if m["kind"] in ("desk", "room") and len(m["plan"]) >= 4 and len(labels(ds, m)) >= 4 and m["w"] > m["h"]]
    m = cands[min(3, len(cands) - 1)] if cands else meta[0]
    im = Image.open(img_path(ds, m))
    plan = [[*it["box"]] for it in m["plan"] if it["cls"]]
    labs = [[(cx - w / 2) * m["w"], (cy - h / 2) * m["h"], (cx + w / 2) * m["w"], (cy + h / 2) * m["h"], c] for c, cx, cy, w, h in labels(ds, m)]
    short = lambda s, n=38: s if len(s) <= n else s[:n - 3] + "..."
    js = {"summary": {"caption": short(m["caption"], 60)}, "items": [{"label": "object", "caption": short(it["caption"]), "bbox": [int(v) for v in it["box"]]} for it in m["plan"][:3]]}
    text = json.dumps(js, indent=1, ensure_ascii=True)
    text = text.replace("\n   ", " ").replace("\n  ]", " ]")
    if len(m["plan"]) > 3:
        text = text.replace("\n ]\n}", f",\n  ... {len(m['plan']) - 3} more\n ]\n}}")
    D["layout"] = {"img": save(im, img_dir / "layout.jpg", 1200), "w": m["w"], "h": m["h"], "plan": [[round(v) for v in b] for b in plan],
                   "labels": [[round(v) for v in b[:4]] + [b[4]] for b in labs], "json": text}

    # ---- scene mix
    D["scenes"] = []
    for k, label in KIND_LABELS:
        ms = by_kind.get(k, [])
        if not ms:
            continue
        pick = rng.choice(ms[:200])
        D["scenes"].append({"kind": k, "label": label, "count": report["kinds"].get(k, len(ms)), "img": save(Image.open(img_path(ds, pick)), img_dir / "scenes" / f"{k}.jpg", 760)})

    # ---- hard negatives with an empty label file
    negs = [m for m in by_kind.get("negative", []) if not labels(ds, m)]
    D["negs"] = [save(Image.open(img_path(ds, m)), img_dir / "negs" / f"{i}.jpg", 600) for i, m in enumerate(rng.sample(negs, min(4, len(negs))))]
    D["negPct"] = round(100 * report["negatives_total"] / max(1, report["images_total"]))

    # ---- VLM verdict examples
    D["verdicts"] = []
    picks = {"yes": [], "no": []}
    for run in map(Path, args.runs):
        if not (run / "vlm.jsonl").exists():
            continue
        for l in (run / "vlm.jsonl").read_text().splitlines():
            r = json.loads(l)
            if r["ceramic"]:
                continue
            bw, bh = r["box"][2] - r["box"][0], r["box"][3] - r["box"][1]
            if min(bw, bh) < 40:
                continue
            picks["yes" if r["cls"] is not None else "no"].append((run, r))
    for want, n in (("yes", 3), ("no", 3)):
        seen = set()
        for run, r in rng.sample(picks[want], len(picks[want])):
            if r["asked"] in seen or len(seen) >= n:
                continue
            seen.add(r["asked"])
            D["verdicts"].append({"img": save(vlm_crop(run, r), img_dir / "vlm" / f"{want}{len(seen)}.jpg", 360), "q": f"Is this {WHAT[r['asked']]}?", "yes": want == "yes"})
    v = report.get("vlm", {})
    yes, no = v.get("yes", 0), v.get("no", 0)
    D["labstats"] = (f"borderline boxes checked by Qwen3-VL: <b>{yes + no:,}</b> &nbsp;·&nbsp; confirmed <b>{yes:,}</b> &nbsp;·&nbsp; rejected <b>{no:,}</b>"
                     f" &nbsp;·&nbsp; ceramics settled: cini <b>{v.get('ceramic_cini', 0)}</b>, vase <b>{v.get('ceramic_vase', 0)}</b>")

    # ---- dataset numbers
    D["dataset"] = {"images": report["images_total"], "boxes": report["boxes_total"], "train": report["images"].get("train", 0),
                    "val": report["images"].get("val", 0), "test": report["images"].get("test", 0), "negatives": report["negatives_total"],
                    "perClass": [report["per_class"][c]["total"] for c in CLASSES]}

    # ---- training
    if (res / "metrics.json").exists():
        mt = json.loads((res / "metrics.json").read_text())
        rows = list(csv.DictReader((res / "results.csv").open()))
        rows = [{k.strip(): v for k, v in r.items()} for r in rows]
        val = mt["val"]
        minutes = round(float(rows[-1].get("time", 0)) / 60) if rows and rows[-1].get("time") else None
        model_name = Path(mt["model"]).stem
        D["training"] = {
            "map50": val["map50"], "map": val["map"], "p": val["p"], "r": val["r"],
            "test": {k: mt["test"][k] for k in ("map50", "map", "p", "r")},
            "perClass": [val["per_class"].get(c, {}).get("ap50", 0) for c in CLASSES],
            "curve": {"epochs": [int(float(r["epoch"])) for r in rows], "map50": [float(r["metrics/mAP50(B)"]) for r in rows], "map": [float(r["metrics/mAP50-95(B)"]) for r in rows]},
            "meta": f"{model_name.upper()} · {len(rows)} EPOCHS · {mt['imgsz']}PX" + (f" · {minutes} MIN" if minutes else ""),
            "code": "\n".join([
                '<span class="ln"><span class="k">from</span> ultralytics <span class="k">import</span> YOLO</span>',
                '<span class="ln"> </span>',
                f'<span class="ln">model = <span class="f">YOLO</span>(<span class="s">"{model_name}.pt"</span>)</span>',
                '<span class="ln">model.<span class="f">train</span>(</span>',
                '<span class="ln">    data=<span class="s">"sherlock.yaml"</span>,  <span class="c"># 18 clues</span></span>',
                f'<span class="ln">    epochs=<span class="n">{len(rows)}</span>, imgsz=<span class="n">{mt["imgsz"]}</span>,</span>',
                '<span class="ln">    project=<span class="s">"sherlock-py"</span>,  <span class="c"># live on Platform</span></span>',
                '<span class="ln">)</span>']),
        }
        if (res / "confusion_matrix_normalized.png").exists():
            D["training"]["cm"] = save(Image.open(res / "confusion_matrix_normalized.png"), img_dir / "cm.jpg", 1100, 90)
        D["onnx"] = {"size_mb": mt.get("onnx_mb"), "opset": mt.get("opset", "auto")}
        onnx = res / f"{res.name}.onnx"
        if onnx.exists():
            (HERE / "models").mkdir(exist_ok=True)
            shutil.copy(onnx, HERE / "models" / "sherlock-yolo26n.onnx")
            try:
                import onnx as ox
                D["onnx"]["opset"] = ox.load(str(onnx), load_external_data=False).opset_import[0].version
            except Exception:
                pass
        D["pipeStats"] = [{"v": f"{report['images_total']:,}", "l": "synthetic images"}, {"v": f"{report['boxes_total']:,}", "l": "auto-labelled boxes"},
                          {"v": f"{val['map50']:.2f}", "l": "mAP50 (val)"}, {"v": f"{mt.get('onnx_mb', '?')} MB", "l": "ONNX in the browser"}]
        D["pipeNodes"] = {"gen": f"{report['images_total']:,} scenes", "lab": f"{report['boxes_total']:,} boxes", "train": f"{model_name}, {len(rows)} epochs", "web": f"{mt.get('onnx_mb', '?')} MB ONNX"}

    # ---- demo images picked with the trained model
    picks_path = res / "demo_picks.json"
    names = {m["name"]: m for m in meta}
    D["demo"] = {"evidence": [], "cctv": [], "twist": []}
    if picks_path.exists():
        pk = json.loads(picks_path.read_text())
        seen_kinds = {}
        for e in pk["evidence"]:
            if len(D["demo"]["evidence"]) >= args.n_evidence:
                break
            if seen_kinds.get(e["kind"], 0) >= 3:
                continue
            seen_kinds[e["kind"]] = seen_kinds.get(e["kind"], 0) + 1
            D["demo"]["evidence"].append(save(Image.open(img_path(ds, names[e["name"]])), img_dir / "evidence" / f"{len(D['demo']['evidence'])}.jpg", 1280, 90))
        for n in pk["cctv"][:6]:
            D["demo"]["cctv"].append(save(Image.open(img_path(ds, names[n])), img_dir / "cctv" / f"{len(D['demo']['cctv'])}.jpg", 1600, 88))
        for t in pk["twist"][:args.n_twist]:
            D["demo"]["twist"].append(save(Image.open(img_path(ds, names[t["name"]])), img_dir / "twist" / f"{len(D['demo']['twist'])}.jpg", None, 92))
    if args.pose and Path(args.pose).exists():
        shutil.copy(args.pose, HERE / "models" / "yolo26n-pose.onnx")

    (HERE / "js" / "data.js").write_text("/* generated by slides/build_assets.py, do not edit by hand */\nwindow.DECK = " + json.dumps(D, indent=1, ensure_ascii=False) + ";\n")
    print("wrote js/data.js:", {k: (len(v) if isinstance(v, (list, dict)) else v) for k, v in D.items() if k != "qr"})


if __name__ == "__main__":
    main()
