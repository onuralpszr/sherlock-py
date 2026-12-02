"""Draw labels on images for a quick visual check.

Usage: python overlay.py runs/dgx1 --out runs/dgx1/overlay [--n 40] [--review]
With --review, boxes from review.jsonl are drawn dashed-thin in grey with their score so borderline cases can be judged.
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

CLASSES = ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
           "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"]
COLORS = ["#4285F4", "#EA4335", "#FBBC04", "#34A853", "#FF6D01", "#46BDC6", "#7B1FA2", "#C2185B", "#FFD600", "#0097A7",
          "#8D6E63", "#5C6BC0", "#D81B60", "#F9A825", "#43A047", "#6D4C41", "#E53935", "#00E5FF"]


def draw(im, rows, review=()):
    d = ImageDraw.Draw(im)
    W, H = im.size
    lw = max(2, round(max(W, H) / 400))
    try:
        font = ImageFont.truetype("DejaVuSans-Bold.ttf", max(12, round(max(W, H) / 60)))
    except OSError:
        font = ImageFont.load_default()
    for c, cx, cy, bw, bh in rows:
        x0, y0, x1, y1 = (cx - bw / 2) * W, (cy - bh / 2) * H, (cx + bw / 2) * W, (cy + bh / 2) * H
        col = COLORS[int(c)]
        d.rectangle([x0, y0, x1, y1], outline=col, width=lw)
        t = CLASSES[int(c)]
        tb = d.textbbox((x0, y0), t, font=font)
        d.rectangle([tb[0] - 2, tb[1] - 2, tb[2] + 2, tb[3] + 2], fill=col)
        d.text((x0, y0), t, fill="black", font=font)
    for r in review:
        x0, y0, x1, y1 = r["box"]
        d.rectangle([x0, y0, x1, y1], outline="#9e9e9e", width=1)
        d.text((x0 + 2, y1 - 14), f"? {CLASSES[r['cls']]} {r['score']:.2f}", fill="#e0e0e0", font=font)
    return im


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("run")
    ap.add_argument("--out", required=True)
    ap.add_argument("--n", type=int, default=40)
    ap.add_argument("--start", type=int, default=0)
    ap.add_argument("--review", action="store_true")
    ap.add_argument("--max-side", type=int, default=900)
    args = ap.parse_args()
    run, out = Path(args.run), Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    rev = {}
    if args.review and (run / "review.jsonl").exists():
        for l in (run / "review.jsonl").read_text().splitlines():
            r = json.loads(l)
            rev.setdefault(r["image"], []).append(r)
    labs = sorted((run / "labels").glob("*.txt"))[args.start:args.start + args.n]
    for lab in labs:
        img = run / "images" / (lab.stem + ".png")
        if not img.exists():
            img = img.with_suffix(".jpg")
        rows = [tuple(map(float, l.split())) for l in lab.read_text().splitlines() if l.strip()]
        im = draw(Image.open(img).convert("RGB"), rows, rev.get(img.name, []))
        im.thumbnail((args.max_side, args.max_side))
        im.save(out / (lab.stem + ".jpg"), quality=85)


if __name__ == "__main__":
    main()
