"""Generate synthetic detective-mystery images for "The Case of the Stolen Kutahya Cini" through a ComfyUI server.

Each image is planned as a MOSS-Image layout prompt (a scene caption plus per-object boxes). The boxes are placement
hints only: the labels come later from the auto-annotation step (dataset_gen/label.py), not from this plan.

Usage:
  python gen.py --server http://127.0.0.1:8188 --out runs/dgx1 --count 2000 --seed-start 0
  python gen.py --out runs/preview --count 20 --plan-only      # print the planned prompts, no GPU needed
Every image gets a record in <out>/meta.jsonl, so an interrupted run resumes where it stopped.
"""
import argparse
import json
import random
import time
import urllib.parse
import urllib.request
from pathlib import Path

CLASSES = ["person", "hat", "glasses", "suspect_mask", "wristwatch", "phone", "umbrella", "magnifying_glass", "evidence_marker",
           "stolen_cini", "vase", "framed_picture", "safe", "case_file", "letter", "footprint", "fingerprint", "tiny_key"]

SIZES = [(1024, 1024), (1152, 896), (896, 1152), (1216, 832), (832, 1216), (1344, 768)]
WIDE_SIZES = [(1920, 1088), (1792, 1024), (1664, 1088)]  # small-object scenes stay at full resolution

# ---------------------------------------------------------------- vocabulary
DESC = {
    "hat": ["a brown tweed deerstalker hat", "a black felt fedora", "a grey flat cap", "a black bowler hat", "a dark knitted beanie",
            "a navy baseball cap", "a beige trilby hat", "a wide-brimmed brown hat"],
    "glasses": ["round wire-rimmed spectacles", "thick black-framed glasses", "dark sunglasses", "tortoiseshell reading glasses",
                "thin metal rectangular glasses", "aviator sunglasses"],
    "suspect_mask": ["a black balaclava covering the face", "an ornate Venetian masquerade eye mask", "a black domino eye mask",
                     "a black cloth mask covering the nose and mouth", "a plain white full-face theatre mask", "a dark bandana tied over the lower face"],
    "wristwatch": ["a brown leather strap analog wristwatch", "a gold wristwatch", "a stainless steel chronograph wristwatch",
                   "a black smartwatch", "a vintage silver wristwatch with a round face"],
    "phone": ["a black smartphone", "a smartphone with a cracked screen", "a white smartphone", "a smartphone in a blue case",
              "an old grey flip phone"],
    "umbrella": ["an open black umbrella", "a closed black umbrella with a curved wooden handle", "an open red umbrella",
                 "an open transparent umbrella", "a closed navy umbrella", "an open dark green umbrella"],
    "magnifying_glass": ["a brass magnifying glass with a wooden handle", "a large round magnifying glass with a black handle",
                         "an antique silver magnifying glass", "a magnifying glass with a leather-wrapped handle"],
    "evidence_marker": ["a yellow folded plastic crime scene evidence marker tent with the black number {n}",
                        "a yellow numbered evidence tent card showing the number {n}", "a bright yellow triangular evidence marker labeled {n}"],
    "stolen_cini": ["an ornate Kutahya cini ceramic plate with cobalt blue and turquoise tulip and carnation patterns on white",
                    "a traditional Turkish Kutahya cini vase painted with blue, turquoise and red floral Ottoman motifs",
                    "a hand-painted blue and white Kutahya cini bowl with intricate floral arabesques",
                    "a decorative Kutahya cini plate with turquoise rumi patterns and a cobalt blue rim",
                    "a small Ottoman style cini tile plate with blue tulips and green leaves"],
    "vase": ["a plain clear glass flower vase with roses", "a tall plain white porcelain vase", "a terracotta clay vase",
             "a matte black ceramic vase with dried flowers", "a green glass vase", "a plain beige stoneware vase"],
    "framed_picture": ["a framed oil painting of a landscape in a gilded frame", "a framed black and white portrait photograph",
                       "a framed painting of a ship at sea", "a small framed family photo", "a framed map of old London",
                       "a framed abstract painting with a thin black frame"],
    "safe": ["a heavy steel safe with a round combination dial and handle", "a black wall safe with a digital keypad",
             "an antique green iron safe with a brass combination dial", "a grey office safe with a keypad and steel handle",
             "a small hotel room safe with an open door and keypad"],
    "case_file": ["a thick manila case file folder stuffed with papers", "a thick black binder of case documents",
                  "a stack of manila folders stamped CONFIDENTIAL", "an open manila case folder with photos clipped inside",
                  "a worn brown file folder tied with a string"],
    "letter": ["a sealed envelope with a red wax seal", "a handwritten letter on cream paper", "a white envelope with a stamp and address",
               "a folded handwritten note", "an old yellowed envelope", "a torn-open envelope with a letter sticking out"],
    "footprint": ["a muddy shoe footprint", "a dusty boot print", "a wet footprint", "a trail of muddy shoe prints", "a sandy sneaker footprint"],
    "fingerprint": ["a black dusted fingerprint", "an inked fingerprint on a white card", "a fingerprint dusted with white powder on dark glass",
                    "a large clear inked thumbprint", "a smudged black fingerprint"],
    "tiny_key": ["a tiny brass key", "a small silver key", "a tiny antique skeleton key", "a small gold key on a thin ring",
                 "a tiny steel padlock key"],
}
SURFACE = {
    "footprint": ["on a dusty wooden floor", "on white floor tiles", "on a beige carpet", "on a marble floor", "on concrete"],
    "fingerprint": ["on a glass window", "on a white sheet of paper", "on a glossy black tabletop", "on a drinking glass",
                    "on a fingerprint record card", "on a mirror"],
    "default": ["on a dark wooden desk", "on a green leather desk pad", "on a light oak table", "on a grey office desk",
                "on a marble side table", "on a cluttered detective desk"],
}
PEOPLE = ["a man in a long beige trench coat", "a woman in a dark wool coat", "an elderly man with a grey beard", "a young woman with curly hair",
          "a middle-aged man in a suit", "a tall man in a black hoodie", "a woman in a red jacket", "a detective in a brown overcoat",
          "a young man in a denim jacket", "a museum security guard in uniform", "an older woman with short white hair",
          "a woman in a blazer", "a man in a grey sweater", "a teenage boy in a parka"]
ACTIONS = ["standing", "walking", "looking over the shoulder", "leaning on a wall", "looking at the camera", "talking", "standing still"]
ROOMS = ["a dim Victorian detective office with bookshelves", "a museum gallery of ceramics at night", "a conference room",
         "a cluttered study with antique furniture", "a hotel corridor", "a living room with a fireplace", "a modern office",
         "a rainy London street at night with gas lamps", "an antique shop", "a library reading room", "a hallway of an old mansion",
         "a museum storage room", "a cafe", "a train station platform"]
LIGHTS = ["dim moody light", "harsh overhead fluorescent light", "warm desk lamp light", "bright conference room light",
          "cold blue night light", "soft window daylight", "flickering gaslight glow", "flash photography", "overcast daylight"]
CAMS = {
    "closeup": ["close-up handheld phone photo", "macro photo", "close-up DSLR photo, shallow depth of field", "slightly blurry close-up phone photo"],
    "desk": ["top-down overhead photo", "high-angle photo", "three-quarter view photo", "handheld phone photo, slight motion blur"],
    "person": ["DSLR photo, 50mm lens", "candid street photo", "webcam photo", "smartphone photo", "slightly motion blurred photo", "medium shot photo"],
    "room": ["wide angle photo", "crime scene photography, wide shot", "photo from the doorway", "handheld wide shot"],
    "cctv": ["grainy CCTV security camera footage from a high ceiling corner, wide angle", "black and white security camera still, high angle",
             "low resolution surveillance camera frame, fisheye, high angle", "night-vision security camera image, high angle"],
}
DISTRACTORS = ["a plain white coffee mug", "blank sheets of white paper", "yellow sticky notes", "a black computer monitor turned off",
               "a black cardboard box", "a stack of books", "a pen and pencil cup", "a keyboard and mouse", "a potted plant",
               "a plain white dinner plate", "a desk lamp", "a black speaker", "a stapler", "a water bottle", "a tissue box",
               "a closed laptop", "a calculator", "a cardboard shipping box", "a pair of scissors", "a coaster"]
EMPTY_PLACES = ["an office desk", "a conference table", "a kitchen counter", "a bare wooden desk", "a home office desk", "a grey metal desk",
                "a white laminate table", "a dark wooden table", "a cafe table", "a cluttered work bench"]
RARE = ["fingerprint", "tiny_key", "safe", "evidence_marker", "stolen_cini", "case_file", "letter", "magnifying_glass"]
CLOSEUP = RARE * 2 + ["fingerprint", "letter", "footprint", "footprint", "vase", "framed_picture", "suspect_mask", "hat", "safe", "tiny_key", "footprint"]
DESK_ITEMS = ["case_file", "letter", "magnifying_glass", "phone", "wristwatch", "tiny_key", "fingerprint", "evidence_marker", "stolen_cini", "glasses", "letter", "fingerprint"]
ROOM_ITEMS = ["vase", "framed_picture", "safe", "safe", "footprint", "footprint", "evidence_marker", "stolen_cini", "umbrella"]
WORN = ["hat", "glasses", "suspect_mask", "suspect_mask", "wristwatch", "phone", "umbrella", "umbrella", "magnifying_glass"]

NEGATIVE = "nsfw, worst quality, bad anatomy, watermark, jpeg artifact, text overlay, timestamp, logo, cartoon, illustration"


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)


def rand_box(rng, w, h, min_frac, max_frac, aspect=(0.7, 1.4), avoid=(), region=None):
    """Random pixel box (x0, y0, x1, y1), sized relative to the short side, inside `region` (default: the canvas)."""
    rx0, ry0, rx1, ry1 = region or (0, 0, w, h)
    for _ in range(60):
        bw = int(rng.uniform(min_frac, max_frac) * min(w, h))
        bh = int(bw * rng.uniform(*aspect))
        bw, bh = max(16, min(bw, rx1 - rx0 - 8)), max(16, min(bh, ry1 - ry0 - 8))
        x0 = rng.randint(rx0 + 4, max(rx0 + 4, rx1 - bw - 4))
        y0 = rng.randint(ry0 + 4, max(ry0 + 4, ry1 - bh - 4))
        box = (x0, y0, x0 + bw, y0 + bh)
        if all(iou(box, a) < 0.05 for a in avoid):
            return box
    return None


def desc(rng, cls):
    return rng.choice(DESC[cls]).format(n=rng.randint(1, 9))


def obj(rng, cls, box, surface=True):
    cap = desc(rng, cls)
    if surface and cls in ("footprint", "fingerprint"):
        cap += " " + rng.choice(SURFACE[cls])
    return {"label": "object", "caption": cap, "box": box, "cls": cls}


def person_with_accessories(rng, w, h, box, n_acc):
    """A character box plus accessory object boxes placed where they would be on the body."""
    x0, y0, x1, y1 = box
    pw, ph = x1 - x0, y1 - y0
    acc = list(dict.fromkeys(rng.sample(WORN, n_acc)))
    if "suspect_mask" in acc and "glasses" in acc and rng.random() < 0.7:
        acc.remove("glasses")
    who = rng.choice(PEOPLE)
    parts = []
    items = []
    for a in acc:
        d = desc(rng, a)
        if a == "hat":
            b = (x0 + int(pw * 0.3), y0, x0 + int(pw * 0.7), y0 + int(ph * 0.09))
            parts.append(f"wearing {d}")
        elif a in ("glasses", "suspect_mask"):
            top = y0 + int(ph * (0.07 if a == "glasses" else 0.06))
            b = (x0 + int(pw * 0.36), top, x0 + int(pw * 0.64), top + int(ph * (0.04 if a == "glasses" else 0.08)))
            parts.append(f"wearing {d}")
        elif a == "wristwatch":
            side = rng.random() < 0.5
            cx = x0 + int(pw * (0.18 if side else 0.82))
            cy = y0 + int(ph * 0.5)
            s = max(12, int(pw * 0.07))
            b = (cx - s, cy - s, cx + s, cy + s)
            parts.append(f"wearing {d} on the wrist")
        elif a == "phone":
            cx, cy, s = x0 + int(pw * rng.uniform(0.3, 0.7)), y0 + int(ph * 0.4), max(16, int(pw * 0.09))
            b = (cx - s, cy - int(s * 1.6), cx + s, cy + int(s * 1.6))
            parts.append(f"holding {d}")
        elif a == "umbrella":
            b = (max(0, x0 - int(pw * 0.15)), max(0, y0 - int(ph * 0.12)), min(w, x1 + int(pw * 0.15)), y0 + int(ph * 0.22)) \
                if "open" in d else (x1 - int(pw * 0.2), y0 + int(ph * 0.35), min(w, x1 + int(pw * 0.05)), y0 + int(ph * 0.9))
            parts.append(f"holding {d}")
        else:  # magnifying glass
            cx, cy, s = x0 + int(pw * rng.uniform(0.25, 0.75)), y0 + int(ph * 0.3), max(16, int(pw * 0.12))
            b = (cx - s, cy - s, cx + s, cy + int(s * 2.2))
            parts.append(f"holding {d}")
        b = (max(0, b[0]), max(0, b[1]), min(w, b[2]), min(h, b[3]))
        items.append({"label": "object", "caption": d, "box": b, "cls": a})
    cap = f"{who} {rng.choice(ACTIONS)}" + (", " + ", ".join(parts) if parts else "")
    return [{"label": "character", "caption": cap, "box": box, "cls": "person"}] + items


def make_scene(rng, w, h, kind):
    """Returns (caption, items). items: label (object/character), caption, box (pixel xyxy), cls (None = context only)."""
    light = rng.choice(LIGHTS)
    items = []
    if kind == "closeup":
        main = rng.choice(CLOSEUP)
        box = rand_box(rng, w, h, 0.4, 0.75)
        items.append(obj(rng, main, box))
        for c in rng.sample([c for c in DESK_ITEMS if c != main], rng.choice([0, 0, 1, 2])):
            b = rand_box(rng, w, h, 0.12, 0.28, avoid=[i["box"] for i in items])
            if b:
                items.append(obj(rng, c, b))
        surface = rng.choice(SURFACE.get(main, SURFACE["default"]))
        caption = f"Realistic {rng.choice(CAMS['closeup'])} of {items[0]['caption']} {surface if main not in ('footprint', 'fingerprint', 'safe') else ''}, {light}."
    elif kind == "desk":
        for c in dict.fromkeys(rng.sample(DESK_ITEMS, rng.randint(3, 6))):
            b = rand_box(rng, w, h, 0.1 if c in ("tiny_key", "fingerprint", "wristwatch") else 0.16, 0.22 if c in ("tiny_key", "fingerprint") else 0.38,
                         avoid=[i["box"] for i in items])
            if b:
                items.append(obj(rng, c, b))
        for d in rng.sample(DISTRACTORS, rng.randint(0, 2)):
            b = rand_box(rng, w, h, 0.1, 0.25, avoid=[i["box"] for i in items])
            if b:
                items.append({"label": "object", "caption": d, "box": b, "cls": None})
        caption = f"Realistic {rng.choice(CAMS['desk'])} of case evidence laid out {rng.choice(SURFACE['default'])}, {light}."
    elif kind == "person":
        n = rng.choices([1, 2, 3], weights=[55, 32, 13])[0]
        slots = [(i * w // n, (i + 1) * w // n) for i in range(n)]
        for sx0, sx1 in slots:
            pw = int((sx1 - sx0) * rng.uniform(0.7, 0.95))
            px0 = rng.randint(sx0, sx1 - pw)
            py0 = int(h * rng.uniform(0.03, 0.2))
            items += person_with_accessories(rng, w, h, (px0, py0, px0 + pw, h), rng.randint(1, 3))
        caption = f"Realistic {rng.choice(CAMS['person'])} in {rng.choice(ROOMS)}, {light}."
    elif kind in ("room", "cctv"):
        n_people = rng.choice([0, 1, 1, 2, 2, 3]) if kind == "cctv" else rng.choice([0, 0, 1])
        for _ in range(n_people):
            ph = int(h * rng.uniform(0.35, 0.65))
            pw = int(ph * rng.uniform(0.3, 0.45))
            b = rand_box(rng, w, h, 0.01, 0.02, avoid=[i["box"] for i in items])  # only for its corner
            if not b:
                continue
            x0 = min(b[0], w - pw - 4)
            y0 = rng.randint(int(h * 0.1), h - ph - 4)
            items += person_with_accessories(rng, w, h, (x0, y0, x0 + pw, y0 + ph), rng.randint(0, 2))
        for c in dict.fromkeys(rng.sample(ROOM_ITEMS, rng.randint(2, 5))):
            small = c in ("evidence_marker", "footprint")
            b = rand_box(rng, w, h, 0.05 if small else 0.12, 0.12 if small else 0.3, avoid=[i["box"] for i in items],
                         region=(0, int(h * 0.55), w, h) if small else None)
            if b:
                items.append(obj(rng, c, b))
        if kind == "room" and rng.random() < 0.6:  # numbered markers next to clues, crime scene style
            for _ in range(rng.randint(1, 3)):
                b = rand_box(rng, w, h, 0.04, 0.08, avoid=[i["box"] for i in items], region=(0, int(h * 0.6), w, h))
                if b:
                    items.append(obj(rng, "evidence_marker", b))
        caption = f"Realistic {rng.choice(CAMS[kind])} of {rng.choice(ROOMS)}" + (" after a theft, a crime scene" if kind == "room" else "") + f", {light}."
    elif kind == "small":
        # wide high-res scene; the tiny key and/or the watch take only a few dozen pixels
        n_people = rng.choice([0, 1, 1, 2])
        for _ in range(n_people):
            ph = int(h * rng.uniform(0.45, 0.8))
            pw = int(ph * 0.4)
            x0 = rng.randint(0, w - pw)
            items += person_with_accessories(rng, w, h, (x0, h - ph, x0 + pw, h), rng.choice([1, 2]))
        targets = rng.choice([["tiny_key"], ["wristwatch"], ["tiny_key", "wristwatch"], ["tiny_key", "tiny_key"]])
        for c in targets:
            s = rng.randint(28, 64)
            b = rand_box(rng, w, h, s / min(w, h), s / min(w, h) * 1.1, avoid=[i["box"] for i in items], region=(0, int(h * 0.4), w, h))
            if b:
                items.append({**obj(rng, c, b), "caption": desc(rng, c) + " lying far away, very small in the frame"})
        for c in rng.sample(["vase", "framed_picture", "safe", "case_file", "letter", "stolen_cini"], rng.randint(1, 3)):
            b = rand_box(rng, w, h, 0.1, 0.25, avoid=[i["box"] for i in items])
            if b:
                items.append(obj(rng, c, b))
        caption = f"Realistic high resolution {rng.choice(CAMS['room'])} of {rng.choice(ROOMS)}, lots of fine detail, {light}."
    else:  # hard negative: distractors only, no target object
        for d in rng.sample(DISTRACTORS, rng.randint(2, 5)):
            b = rand_box(rng, w, h, 0.12, 0.35, avoid=[i["box"] for i in items])
            if b:
                items.append({"label": "object", "caption": d, "box": b, "cls": None})
        # tight framing on a surface: wide shots of rooms bring in frames, vases and people, which are real classes
        caption = (f"Realistic {rng.choice(CAMS['desk'] + CAMS['closeup'])} of everyday objects on {rng.choice(EMPTY_PLACES)}, {light}. "
                   f"Plain bare surface, nothing else in the frame.")
    return caption, items


KIND_WEIGHTS = {"closeup": 21, "desk": 15, "person": 17, "room": 14, "cctv": 9, "small": 6, "negative": 22}


def layout_prompt(caption, items, w, h):
    # same encoding as ComfyUI's MOSSImageLayoutPrompt: absolute pixel yxyx with the origin at the canvas centre
    out = [{"label": it["label"], "caption": it["caption"],
            "bbox": [it["box"][1] - h // 2, it["box"][0] - w // 2, it["box"][3] - h // 2, it["box"][2] - w // 2]} for it in items]
    return json.dumps({"summary": {"caption": caption}, "items": out, "bbox_coord_space": "abs_centralized", "bbox_format": "yxyx"},
                      ensure_ascii=False, separators=(",", ":"))


def build_graph(text, w, h, seed, steps, cfg, prefix):
    """ComfyUI API graph; the same graph is saved as workflows/moss_layout_api.json."""
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "moss_image_sft_int8_convrot.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3.5_9b_w4a8_gptq.safetensors", "type": "moss_image", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "flux2-vae_small.safetensors"}},
        "4": {"class_type": "SkipLayerGuidanceDiTSimple", "inputs": {"model": ["1", 0], "double_layers": "", "single_layers": "22", "start_percent": 0.0, "end_percent": 0.5}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": text}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": NEGATIVE}},
        "7": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}},
        "8": {"class_type": "KSampler", "inputs": {"model": ["4", 0], "positive": ["5", 0], "negative": ["6", 0], "latent_image": ["7", 0], "seed": seed,
                                                    "steps": steps, "cfg": cfg, "sampler_name": "er_sde", "scheduler": "simple", "denoise": 1.0}},
        "9": {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["3", 0]}},
        "10": {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": prefix}},
    }


def api(server, path, data=None):
    req = urllib.request.Request(server + path, data=json.dumps(data).encode() if data is not None else None, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return r.read()


def plan(seed, scale):
    rng = random.Random(seed)
    kind = rng.choices(list(KIND_WEIGHTS), weights=list(KIND_WEIGHTS.values()))[0]
    w, h = rng.choice(WIDE_SIZES if kind == "small" else SIZES)
    if kind != "small":
        w, h = round(w * scale / 16) * 16, round(h * scale / 16) * 16
    caption, items = make_scene(rng, w, h, kind)
    return kind, w, h, caption, items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--server", default="http://127.0.0.1:8188")
    ap.add_argument("--out", required=True)
    ap.add_argument("--count", type=int, default=50)
    ap.add_argument("--seed-start", type=int, default=0, help="give each machine its own range so images never repeat")
    ap.add_argument("--steps", type=int, default=20)
    ap.add_argument("--cfg", type=float, default=2.5)
    ap.add_argument("--scale", type=float, default=0.8, help="scale of the ~1MP sizes; YOLO trains at 640 so 1MP is more than it needs")
    ap.add_argument("--plan-only", action="store_true")
    args = ap.parse_args()

    out = Path(args.out)
    (out / "images").mkdir(parents=True, exist_ok=True)
    meta_path = out / "meta.jsonl"
    done = {json.loads(l)["seed"] for l in meta_path.read_text().splitlines() if l.strip()} if meta_path.exists() else set()

    for seed in range(args.seed_start, args.seed_start + args.count):
        if seed in done:
            continue
        kind, w, h, caption, items = plan(seed, args.scale)
        text = layout_prompt(caption, items, w, h)
        if args.plan_only:
            print(f"--- seed {seed} {kind} {w}x{h}\n{caption}\n" + "\n".join(f"  [{i['cls']}] {i['caption']}" for i in items))
            continue
        t0 = time.time()
        pid = json.loads(api(args.server, "/prompt", {"prompt": build_graph(text, w, h, seed, args.steps, args.cfg, f"sherlock/{seed:07d}")}))["prompt_id"]
        while True:
            hist = json.loads(api(args.server, f"/history/{pid}"))
            if pid in hist and hist[pid]["status"].get("completed") is not None:
                break
            time.sleep(0.5)
        entry = hist[pid]
        if entry["status"]["status_str"] != "success":
            print(f"seed {seed} failed: {entry['status'].get('messages')}", flush=True)
            continue
        img = entry["outputs"]["10"]["images"][0]
        q = urllib.parse.urlencode({"filename": img["filename"], "subfolder": img["subfolder"], "type": img["type"]})
        name = f"{seed:07d}.png"
        (out / "images" / name).write_bytes(api(args.server, f"/view?{q}"))
        rec = {"seed": seed, "image": name, "width": w, "height": h, "kind": kind, "caption": caption,
               "items": [{**i, "box": list(i["box"])} for i in items], "steps": args.steps, "seconds": round(time.time() - t0, 1)}
        with meta_path.open("a") as f:
            f.write(json.dumps(rec) + "\n")
        print(f"seed {seed} {kind} {w}x{h} {rec['seconds']}s", flush=True)


if __name__ == "__main__":
    main()
