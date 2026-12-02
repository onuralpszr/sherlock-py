"""Package labelled generation runs as an Ultralytics YOLO dataset, plus a report and sanity-check grids.

Usage: python export.py runs/dgx1 runs/dgx2 --out ../dataset
Writes:
  dataset/images/{train,val,test}/*.jpg, dataset/labels/{train,val,test}/*.txt, dataset/data.yaml
  dataset/report.json + dataset/REPORT.md   class distribution per split, scene kinds, labelling stats
  dataset/meta.jsonl                        scene kind, caption and planned layout per image (used by the slides)
  dataset/sanity/                           one grid of labelled samples per class + an overview grid

Rules: non-negative scenes that ended up with no label at all are dropped (usually a failed generation); hard negatives
that the labeller found objects in keep those labels. The split is 80/10/10, chosen from a hash of the seed so it is stable.
"""
import argparse
import hashlib
import json
import random
import shutil
from collections import Counter
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

CLASSES = ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
           "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"]
COLORS = ["#4285F4", "#EA4335", "#FBBC04", "#34A853", "#FF6D01", "#46BDC6", "#7B1FA2", "#C2185B", "#FFD600", "#0097A7",
          "#8D6E63", "#5C6BC0", "#D81B60", "#F9A825", "#43A047", "#6D4C41", "#E53935", "#00E5FF"]


# Hard-negative scenes only contain distractors by construction (sticky notes, blank paper, calculators, keyboards...).
# The labeller reads those as evidence markers, letters, phones and keys, so in these scenes only real context objects
# the generator likes to add are kept; everything else is a look-alike and the image stays a hard negative.
KEEP_IN_NEGATIVE = {0, 6, 10, 11}  # person, umbrella, vase, framed_picture

# same floor as label.py, for runs labelled before it was added (printed characters taken for "letters")
MIN_SIDE = {14: 0.03, 13: 0.03}


def split_of(seed):
    h = int(hashlib.md5(str(seed).encode()).hexdigest(), 16) % 100
    return "train" if h < 80 else "val" if h < 90 else "test"


def read_labels(path):
    rows = []
    if path.exists():
        for l in path.read_text().splitlines():
            p = l.split()
            if len(p) == 5:
                c, cx, cy, w, h = int(p[0]), *map(float, p[1:])
                if w > 0.002 and h > 0.002 and not (c in MIN_SIDE and min(w, h) < MIN_SIDE[c]):
                    rows.append((c, cx, cy, w, h))
    # identical boxes can be written twice (label.py + vlm_verify.py on a re-run): keep one
    return list(dict.fromkeys(rows))


def font(size):
    for f in ("DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


def draw(im, rows, highlight=None):
    d = ImageDraw.Draw(im)
    W, H = im.size
    lw = max(2, round(max(W, H) / 350))
    f = font(max(14, round(max(W, H) / 45)))
    for c, cx, cy, w, h in rows:
        x0, y0, x1, y1 = (cx - w / 2) * W, (cy - h / 2) * H, (cx + w / 2) * W, (cy + h / 2) * H
        col = COLORS[c]
        d.rectangle([x0, y0, x1, y1], outline=col, width=lw * (2 if c == highlight else 1))
        tb = d.textbbox((x0, y0), CLASSES[c], font=f)
        d.rectangle([tb[0] - 2, tb[1] - 2, tb[2] + 2, tb[3] + 2], fill=col)
        d.text((x0, y0), CLASSES[c], fill="black", font=f)
    return im


def grid(tiles, cols, cell, title=None):
    rows = (len(tiles) + cols - 1) // cols
    top = 50 if title else 0
    g = Image.new("RGB", (cols * cell, rows * cell + top), "#15181c")
    if title:
        ImageDraw.Draw(g).text((14, 10), title, fill="#e9dcc0", font=font(28))
    for i, t in enumerate(tiles):
        t = t.copy()
        t.thumbnail((cell - 8, cell - 8))
        g.paste(t, ((i % cols) * cell + (cell - t.width) // 2, (i // cols) * cell + top + (cell - t.height) // 2))
    return g


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("runs", nargs="+")
    ap.add_argument("--out", default="../dataset")
    ap.add_argument("--quality", type=int, default=92)
    args = ap.parse_args()

    out = Path(args.out)
    for sub in ("images", "labels", "sanity"):
        if (out / sub).exists():
            shutil.rmtree(out / sub)
    for split in ("train", "val", "test"):
        (out / "images" / split).mkdir(parents=True)
        (out / "labels" / split).mkdir(parents=True)
    (out / "sanity").mkdir()

    counts = {s: Counter() for s in ("train", "val", "test")}
    n_img = Counter()
    kinds = Counter()
    negatives = Counter()
    dropped = 0
    neg_dropped = 0
    vlm = Counter()
    per_class_samples = {i: [] for i in range(len(CLASSES))}
    meta_out = (out / "meta.jsonl").open("w")
    for run in map(Path, args.runs):
        if (run / "vlm.jsonl").exists():
            for l in (run / "vlm.jsonl").read_text().splitlines():
                r = json.loads(l)
                vlm["ceramic_" + ("cini" if r["cls"] == 9 else "vase" if r["cls"] == 10 else "none") if r["ceramic"] else ("yes" if r["cls"] is not None else "no")] += 1
        labelled = set()
        if (run / "label.jsonl").exists():
            labelled = {json.loads(l)["image"] for l in (run / "label.jsonl").read_text().splitlines() if l.strip()}
        for l in (run / "meta.jsonl").read_text().splitlines():
            rec = json.loads(l)
            if rec["image"] not in labelled:
                continue
            stem = Path(rec["image"]).stem
            rows = read_labels(run / "labels" / f"{stem}.txt")
            if rec["kind"] == "negative":
                neg_dropped += sum(r[0] not in KEEP_IN_NEGATIVE for r in rows)
                rows = [r for r in rows if r[0] in KEEP_IN_NEGATIVE]
            elif not rows:
                dropped += 1
                continue
            split = split_of(rec["seed"])
            name = f"{run.name}_{stem}"
            im = Image.open(run / "images" / rec["image"]).convert("RGB")
            im.save(out / "images" / split / f"{name}.jpg", quality=args.quality)
            (out / "labels" / split / f"{name}.txt").write_text("".join(f"{c} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}\n" for c, cx, cy, w, h in rows))
            n_img[split] += 1
            kinds[rec["kind"]] += 1
            if not rows:
                negatives[split] += 1
            for c, *_ in rows:
                counts[split][c] += 1
            for c in {r[0] for r in rows}:
                per_class_samples[c].append((split, name))
            meta_out.write(json.dumps({"name": name, "split": split, "kind": rec["kind"], "w": rec["width"], "h": rec["height"],
                                       "caption": rec["caption"], "plan": [{"cls": i["cls"], "caption": i["caption"], "box": i["box"]} for i in rec["items"]]}) + "\n")
    meta_out.close()

    (out / "data.yaml").write_text("# Sherlock.py: The Case of the Stolen Kutahya Cini (synthetic, ComfyUI + SAM 3 + Qwen3-VL labels)\n"
                                   "train: images/train\nval: images/val\ntest: images/test\n\nnames:\n" +
                                   "".join(f"  {i}: {c}\n" for i, c in enumerate(CLASSES)))

    total = {c: sum(counts[s][c] for s in counts) for c in range(len(CLASSES))}
    report = {
        "images": dict(n_img), "images_total": sum(n_img.values()), "dropped_empty": dropped, "negative_lookalikes_removed": neg_dropped,
        "negatives": dict(negatives), "negatives_total": sum(negatives.values()),
        "boxes_total": sum(total.values()), "kinds": dict(kinds), "vlm": dict(vlm),
        "per_class": {CLASSES[c]: {"total": total[c], **{s: counts[s][c] for s in counts}, "images": len(per_class_samples[c])} for c in range(len(CLASSES))},
    }
    (out / "report.json").write_text(json.dumps(report, indent=2))

    md = ["# Dataset report", "", f"Images: {report['images_total']} (train {n_img['train']}, val {n_img['val']}, test {n_img['test']}), "
          f"hard negatives with empty labels: {report['negatives_total']}, boxes: {report['boxes_total']}, dropped empty scenes: {dropped}.", "",
          f"Look-alike boxes removed from hard-negative scenes (sticky notes taken for evidence markers, blank paper for letters, ...): {neg_dropped}.", "",
          "Scene kinds: " + ", ".join(f"{k} {v}" for k, v in kinds.most_common()) + ".", "",
          "VLM check of borderline boxes: " + ", ".join(f"{k} {v}" for k, v in sorted(vlm.items())) + ".", "",
          "| id | class | boxes | train | val | test | images |", "|---:|---|---:|---:|---:|---:|---:|"]
    for c in range(len(CLASSES)):
        md.append(f"| {c} | {CLASSES[c]} | {total[c]} | {counts['train'][c]} | {counts['val'][c]} | {counts['test'][c]} | {len(per_class_samples[c])} |")
    md += ["", "Sanity grids per class are in `sanity/` (boxes of the class are drawn thicker)."]
    (out / "REPORT.md").write_text("\n".join(md) + "\n")

    # sanity grids: 8 random samples per class with every label drawn, the class of interest thicker
    rng = random.Random(0)
    overview = []
    for c in range(len(CLASSES)):
        picks = rng.sample(per_class_samples[c], min(8, len(per_class_samples[c])))
        tiles = []
        for split, name in picks:
            rows = read_labels(out / "labels" / split / f"{name}.txt")
            tiles.append(draw(Image.open(out / "images" / split / f"{name}.jpg").convert("RGB"), rows, highlight=c))
        if tiles:
            grid(tiles, 4, 420, f"{c} {CLASSES[c]} ({total[c]} boxes)").save(out / "sanity" / f"{c:02d}_{CLASSES[c]}.jpg", quality=85)
            overview.append(tiles[0])
    if overview:
        grid(overview, 6, 320).save(out / "sanity" / "overview.jpg", quality=85)
    print(json.dumps({k: v for k, v in report.items() if k != "per_class"}, indent=1))
    print("\n".join(md[8:]))


if __name__ == "__main__":
    main()
