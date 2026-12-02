"""Re-check boxes that label.py kept automatically under older, looser per-class thresholds.

label.py's KEEP thresholds were raised for look-alike classes (yellow sticky notes taken for evidence markers, blank
paper for letters, ...). For images labelled before that, this finds auto-kept boxes whose SAM 3 score is below the new
threshold, asks the VLM with the stricter question from vlm_verify.py, and deletes the rows it rejects.

Usage: python recheck.py runs/dgx1 runs/dgx2 --old 0.5
Logs every decision to <run>/recheck.jsonl and skips boxes already in it.
"""
import argparse
import json
from pathlib import Path

import torch
from PIL import Image
from transformers import AutoModelForImageTextToText, AutoProcessor

from label import KEEP
from vlm_verify import WHAT, crop

OLD_KEEP = {5: 0.85, 17: 0.85, 10: 0.8, 1: 0.7, 12: 0.7, 13: 0.7, 15: 0.7, 16: 0.7, 11: 0.6, 3: 0.7}


def row(cls, box, W, H):
    x0, y0, x1, y1 = box
    return f"{cls} {(x0 + x1) / 2 / W:.6f} {(y0 + y1) / 2 / H:.6f} {(x1 - x0) / W:.6f} {(y1 - y0) / H:.6f}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("runs", nargs="+")
    ap.add_argument("--old", type=float, default=0.5, help="the default --keep label.py ran with")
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
        done = set()
        if (run / "recheck.jsonl").exists():
            done = {(r["image"], tuple(r["box"])) for r in map(json.loads, (run / "recheck.jsonl").read_text().splitlines())}
        todo = []
        for l in (run / "label.jsonl").read_text().splitlines():
            rec = json.loads(l)
            for d in rec["dets"]:
                c, s = d["cls"], d["score"]
                old, new = OLD_KEEP.get(c, args.old), KEEP.get(c, args.old)
                if new > old and old <= s < new and not d.get("ceramic") and (rec["image"], tuple(d["box"])) not in done:
                    todo.append((rec, d))
        print(f"{run}: {len(todo)} boxes to re-check", flush=True)
        log = (run / "recheck.jsonl").open("a")
        removed = 0
        for i in range(0, len(todo), args.batch):
            chunk = todo[i:i + args.batch]
            ims = [crop(Image.open(run / "images" / rec["image"]).convert("RGB"), d["box"]) for rec, d in chunk]
            answers = ask(ims, [f"Is the object inside the red box {WHAT[d['cls']]}? Answer yes or no." for _, d in chunk])
            for (rec, d), a in zip(chunk, answers):
                keep = a.startswith("yes")
                if not keep:
                    lab = run / "labels" / f"{Path(rec['image']).stem}.txt"
                    target = row(d["cls"], d["box"], rec["w"], rec["h"])
                    # label rows were written from unrounded boxes: match on class and centre/size within rounding
                    t = list(map(float, target.split()))
                    lines = lab.read_text().splitlines()
                    keep_lines = [ln for ln in lines if not (int(ln.split()[0]) == d["cls"] and all(abs(float(a) - b) < 2e-3 for a, b in zip(ln.split()[1:], t[1:])))]
                    removed += len(lines) - len(keep_lines)
                    lab.write_text("".join(x + "\n" for x in keep_lines))
                log.write(json.dumps({"image": rec["image"], "box": d["box"], "cls": d["cls"], "score": d["score"], "answer": a, "kept": keep}) + "\n")
            log.flush()
            print(f"  {i + len(chunk)}/{len(todo)} removed {removed}", flush=True)


if __name__ == "__main__":
    main()
