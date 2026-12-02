"""Check borderline auto-labels with a vision-language model (Qwen3-VL) and add the confirmed ones to the labels.

label.py keeps confident SAM 3 boxes and writes the rest to <run>/review.jsonl. For each of those boxes this script
crops the region (with some context around it) and asks the VLM a short question:
  * normal boxes: "Is the object in the red box a <class description>? yes/no"
  * ceramics flagged by label.py: "cini" (hand-painted Turkish Kutahya ceramic), "vase" (plain vase) or "neither"
Confirmed boxes are appended to <run>/labels/<image>.txt; every answer is logged to <run>/vlm.jsonl.

Usage: python vlm_verify.py runs/dgx1 [--model Qwen/Qwen3-VL-4B-Instruct]
"""
import argparse
import json
from pathlib import Path

import torch
from PIL import Image, ImageDraw
from transformers import AutoModelForImageTextToText, AutoProcessor

CLASSES = ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
           "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"]
WHAT = {
    0: "a person (a real human, not a statue, poster or painting)", 1: "a hat or cap (worn or lying somewhere, not a bottle cap or lid)", 2: "a pair of eyeglasses or sunglasses (not scissors or a pen)",
    3: "a mask worn over the face (balaclava, masquerade mask, face covering)", 4: "a wristwatch or smartwatch",
    5: "a mobile phone or smartphone (not a tablet, mirror, remote or wallet)", 6: "an umbrella", 7: "a magnifying glass", 8: "a yellow folded tent-shaped crime scene evidence marker with a printed number (not a sticky note, sign or flat paper)",
    9: "a hand-painted Turkish cini ceramic with blue or turquoise floral patterns", 10: "a vase (a flower or decorative vase, not a plant pot, cup, jar or bottle)",
    11: "a framed picture, painting or photo", 12: "a safe (a strongbox with a dial or keypad lock)",
    13: "a case file, manila file folder or document binder (not a book or a box)", 14: "an envelope, or a letter or note with handwriting on it (not blank paper, a printed document or a book)", 15: "a footprint or shoe print on a surface",
    16: "a fingerprint", 17: "a small metal key (not a hook, switch, screw or lock)",
}


def crop(im, box, pad=0.35, min_side=224):
    """Crop around the box with context and draw the box in red so the model knows which object is meant."""
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    side = max(bw, bh) * (1 + 2 * pad)
    side = max(side, min_side)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    c = (max(0, cx - side / 2), max(0, cy - side / 2), min(im.width, cx + side / 2), min(im.height, cy + side / 2))
    out = im.crop(c).copy()
    d = ImageDraw.Draw(out)
    d.rectangle([x0 - c[0], y0 - c[1], x1 - c[0], y1 - c[1]], outline="red", width=max(2, round(side / 150)))
    if max(out.size) < 448:
        s = 448 / max(out.size)
        out = out.resize((round(out.width * s), round(out.height * s)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("runs", nargs="+")
    ap.add_argument("--model", default="Qwen/Qwen3-VL-4B-Instruct")
    ap.add_argument("--batch", type=int, default=16)
    args = ap.parse_args()

    proc = AutoProcessor.from_pretrained(args.model)
    proc.tokenizer.padding_side = "left"
    model = AutoModelForImageTextToText.from_pretrained(args.model, dtype=torch.bfloat16).to("cuda").eval()

    def ask(images, questions):
        msgs = [[{"role": "user", "content": [{"type": "image"}, {"type": "text", "text": q}]}] for q in questions]
        texts = [proc.apply_chat_template(m, add_generation_prompt=True, tokenize=False) for m in msgs]
        inputs = proc(text=texts, images=images, return_tensors="pt", padding=True).to(model.device)
        with torch.no_grad():
            out = model.generate(**inputs, max_new_tokens=4, do_sample=False)
        return [a.strip().lower() for a in proc.batch_decode(out[:, inputs["input_ids"].shape[1]:], skip_special_tokens=True)]

    for run in map(Path, args.runs):
        items = [json.loads(l) for l in (run / "review.jsonl").read_text().splitlines() if l.strip()]
        done = set()
        if (run / "vlm.jsonl").exists():
            done = {(r["image"], tuple(r["box"])) for r in map(json.loads, (run / "vlm.jsonl").read_text().splitlines())}
        items = [it for it in items if (it["image"], tuple(it["box"])) not in done]
        print(f"{run}: {len(items)} boxes to check", flush=True)
        cache = {}
        log = (run / "vlm.jsonl").open("a")
        stats = {"yes": 0, "no": 0}
        for i in range(0, len(items), args.batch):
            chunk = items[i:i + args.batch]
            ims, qs = [], []
            for it in chunk:
                if it["image"] not in cache:
                    cache.clear()
                    cache[it["image"]] = Image.open(run / "images" / it["image"]).convert("RGB")
                ims.append(crop(cache[it["image"]], it["box"]))
                if it.get("ceramic"):
                    qs.append("Look at the object in the red box. Answer with one word: 'cini' if it is a hand-painted Turkish/Ottoman "
                              "ceramic with blue, turquoise or colourful floral patterns, 'vase' if it is a plain or simply decorated vase "
                              "or pot, or 'neither'.")
                else:
                    qs.append(f"Is the object inside the red box {WHAT[it['cls']]}? Answer yes or no.")
            answers = ask(ims, qs)
            for it, a in zip(chunk, answers):
                cls = None
                if it.get("ceramic"):
                    cls = 9 if a.startswith("cini") else 10 if a.startswith("vase") else None
                elif a.startswith("yes"):
                    cls = it["cls"]
                stats["yes" if cls is not None else "no"] += 1
                if cls is not None:
                    im = cache.get(it["image"]) or Image.open(run / "images" / it["image"])
                    W, H = im.size
                    x0, y0, x1, y1 = it["box"]
                    with (run / "labels" / f"{Path(it['image']).stem}.txt").open("a") as f:
                        f.write(f"{cls} {(x0 + x1) / 2 / W:.6f} {(y0 + y1) / 2 / H:.6f} {(x1 - x0) / W:.6f} {(y1 - y0) / H:.6f}\n")
                log.write(json.dumps({"image": it["image"], "box": it["box"], "asked": it["cls"], "ceramic": bool(it.get("ceramic")),
                                      "score": it["score"], "answer": a, "cls": cls}) + "\n")
            log.flush()
            print(f"  {i + len(chunk)}/{len(items)} {stats}", flush=True)


if __name__ == "__main__":
    main()
