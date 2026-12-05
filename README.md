<p align="center">
  <img src="docs/banner.jpg" alt="Sherlock.py: Solving a Mystery Live with Computer Vision" width="100%">
</p>

<h1 align="center">🕵️ Sherlock.py</h1>
<p align="center"><b>Solving a Mystery Live with Computer Vision</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/GDG-K%C3%BCtahya-4285F4?logo=google&logoColor=white" alt="GDG Kütahya">
  <img src="https://img.shields.io/badge/5%20Dec-2026-b8862f" alt="5 December 2026">
  <img src="https://img.shields.io/badge/Ultralytics-YOLO26-042AFF" alt="Ultralytics YOLO26">
  <img src="https://img.shields.io/badge/WebGPU-in%20the%20browser-62D6E3" alt="WebGPU">
  <img src="https://img.shields.io/badge/data-100%25%20synthetic-8a3b2e" alt="Synthetic data">
  <img src="https://img.shields.io/badge/license-AGPL--3.0-green" alt="AGPL-3.0">
</p>

> *"It is a capital mistake to theorize before one has data."* 🔍

Talk at **GDG Kütahya, 5 December 2026**, by **Onuralp Sezer** (Senior Machine Learning Engineer, Ultralytics).

🌐 **Slides:** [sherlock-py.onuralpsezer.com](https://sherlock-py.onuralpsezer.com) &nbsp;·&nbsp;
🔍 **Field kit for your phone:** [sherlock-py.onuralpsezer.com/detective.html](https://sherlock-py.onuralpsezer.com/detective.html)

🏺 A fictional case, *The Case of the Stolen Kütahya Çini*, solved live on stage:

* 🎨 a **synthetic dataset** made with ComfyUI (3,399 images, no photo taken by anyone)
* 🏷️ **auto-labelled** with SAM 3 and double-checked by a vision-language model (24,557 boxes)
* 🧠 an **Ultralytics YOLO26n** detector for 18 clues
* 🌐 a **browser slide deck** that runs the model live on WebGPU with `@ultralytics/yolo`, no server

<p align="center">
  <img src="docs/slides.jpg" alt="Slides preview" width="100%">
</p>

## 🗂️ What is in the case file

```
dataset_gen/   🎨 ComfyUI generation, auto-labelling (SAM 3 + Qwen3-VL), export to YOLO format
dataset/       📦 YOLO dataset: data.yaml, labels, report, sanity-check grids (images are not in git, see below)
training/      🏋️ sherlock.yaml for yolo train, report.py for metrics and demo picks; results/ holds metrics, plots, ONNX
slides/        🎬 the deck and the phone field kit: python -m http.server, then open http://localhost:8000
docs/          🖼️ README images
.github/       🚀 publishes slides/ to GitHub Pages on every push to main
```

## 🎬 Run the slides

```bash
cd slides
python -m http.server
# open http://localhost:8000 in Chrome or Edge
```

💡 It needs `http://` (not `file://`) and internet on the first load, to fetch ONNX Runtime Web (cached afterwards).

| Key | Action |
|---|---|
| `→` `Space` `PageDown` | next step / slide |
| `←` `PageUp` | back |
| `F` | fullscreen |
| `O` or `Esc` | slide overview, click to jump (or type a number and `Enter`) |
| `N` | speaker notes window with timer, planned time per slide and a 30 minute pace bar |
| `K` | on-stage clock and pace marker; `R` restarts the timer |
| `M` / `C` | live slide: model (Sherlock, Pose, Both) / source (Webcam, Evidence, CCTV) |
| `T` | plot twist slide: whole image vs tiled inference (`→` also reveals the tiled result) |
| `L` | detective torch: the room goes dark and a spotlight follows the mouse (wheel changes its size) |
| `W` | weather on or off (rain and lightning on the night slides), off by default and remembered; `?weather` starts with it on, `?iris` opens dark slides with a magnifier iris |
| `P` | Pip the beagle on or off; he walks along the progress bar and has a line for every slide (click him, or click five times for a trick) |
| `T` | English or Turkish (Türkçe) for the whole deck, Pip and Holmes included; also the EN/TR switch in the top right corner, `?lang=tr` or `?lang=en`, remembered for next time. Phones pick Turkish by themselves when the phone is set to Turkish. On the plot twist slide `T` stays the tiling switch |

URL options for the live slide: `?src=evidence` or `?src=cctv` starts without the webcam, `?model=both`,
`?device=cpu` or `?device=webgpu` forces the backend, `?static` shows every slide fully built (for screenshots or PDF).
If the browser has no real WebGPU adapter (none, or only a software one), the deck runs on the wasm CPU build and shows
it in the device panel. Without a webcam it falls back to the evidence photos.

### 📱 On a phone

The deck works in portrait and landscape: swipe or tap the edges to move, and in portrait the story of each slide sits
under it. The live demo on a phone is the **field kit** (`detective.html`), a small game:

* 🔍 move a magnifying glass over the camera view (or the evidence photos); clues only show under the glass
* 🌒 the dark creeps in from the corners until you find the next clue, then lifts
* 🗂️ every find is stamped CLUE FOUND and goes into your casebook, then the case is closed
* ⏱️ a 2 minute clock, and every clue adds 15 seconds (a golden +15s flies into it); the last ten seconds tick and pulse
  red, and at zero the thief gets away; the gear sets it to off, 1, 2 or 3 minutes, a link can too (`?timer=60`)
* ⚙️ the gear changes the search style (magnifier, torch, show all), lens size, zoom, how dark it gets, how many clues
  close the case, the time limit, the language, camera, sound and vibration; links can preset them, e.g. `detective.html?goal=3&mode=torch`
* 🥚 double-tap and Holmes moves the lens to a clue; the title hides one more surprise

Phones only open the camera on an https page, so use the published site (or localhost) for the camera.
On a phone the field kit can be added to the home screen and opens full screen like an app.

### 📴 Offline

Venue Wi-Fi can fail, so the talk does not need it. The ONNX Runtime Web files are vendored in `slides/vendor/ort`, so
nothing loads from a CDN. On the published site a service worker saves the deck, models, photos and runtime: open
the deck once on the laptop, wait for the **works offline** badge, and everything keeps running with no network.
Every deploy gets a fresh cache: the styles and scripts get new links, the worker fetches past the browser cache, and an
open page reloads by itself when it just opened (mid-talk it only offers a tap to reload). The runtime's usage ping is
turned off, so no request leaves the page.

## 🔎 The 18 clues

| | | | | | |
|---|---|---|---|---|---|
| 0 🧍 person | 1 🎩 hat | 2 👓 glasses | 3 🎭 suspect_mask | 4 ⌚ wristwatch | 5 📱 phone |
| 6 ☂️ umbrella | 7 🔍 magnifying_glass | 8 🟨 evidence_marker | 9 🏺 stolen_cini | 10 ⚱️ vase | 11 🖼️ framed_picture |
| 12 🔐 safe | 13 📁 case_file | 14 ✉️ letter | 15 👣 footprint | 16 🫆 fingerprint | 17 🗝️ tiny_key |

## 🧪 Reproduce the investigation

Everything ran on two GPU machines (NVIDIA DGX Spark, GB10) and was driven from a laptop. Python 3.12, `torch` (CUDA 13),
`ultralytics`, `transformers`, plus the Ultralytics CLIP package for SAM 3 text prompts:

```bash
python -m venv .venv && .venv/bin/pip install torch torchvision --index-url https://download.pytorch.org/whl/cu130
.venv/bin/pip install ultralytics transformers onnx onnxslim onnxruntime "qrcode[pil]" git+https://github.com/ultralytics/CLIP.git
```

### 1️⃣ Forge the evidence with ComfyUI (`dataset_gen/gen.py`)

ComfyUI with the MOSS-Image model (`moss_image_sft_int8_convrot`, Qwen3.5 9B text encoder, Flux2 small VAE). Each image is
a *layout prompt*: a scene caption plus a caption and a box per object. Seven scene kinds: close-ups of rare clues, desks
from above, people with worn and held accessories, crime scenes, CCTV angles, wide high-resolution scenes with tiny keys
and watches, and hard negatives (mugs, blank paper, sticky notes, black boxes, monitors) with empty label files.

```bash
python dataset_gen/gen.py --server http://127.0.0.1:8188 --out runs/case-run1 --count 1700 --seed-start 0 --steps 16
python dataset_gen/gen.py --out runs/preview --count 20 --plan-only     # see the prompts without a GPU
```

The API graph is in `dataset_gen/workflows/moss_layout_api.json`; an example layout prompt and prompt samples per scene
kind are next to it. Seeds make every image reproducible; give each machine its own seed range.

🪄 **Another way, no GPU needed:** on [Ultralytics Platform](https://platform.ultralytics.com), upload a few real photos of
your scene and use [Generate similar images](https://docs.ultralytics.com/platform/data/datasets#generate-similar-images)
(right-click an image). It makes up to 16 variations per photo with Ultralytics Image 4B and adds the ones you keep to
the dataset, unlabeled and ready for step 2.

🤖 **And for the labels:** [Ultralytics VLM](https://www.ultralytics.com/vlm) finds objects from a text description with no
training (open vocabulary). It is a second way to do the first labeling pass below: describe the 18 clues, let it draw
the boxes, and review them in Smart Annotation on the Platform before training.

### 2️⃣ Auto-label (`label.py`, `vlm_verify.py`, `export.py`)

* `label.py`: SAM 3 (`sam3.pt`, Ultralytics `SAM3SemanticPredictor`) is queried with short text prompts for all 18 classes
  on every image (the layout boxes are only hints, the generator moves and adds objects). Duplicates are merged;
  ceramics are split into `stolen_cini` and `vase` by the share of cobalt/turquoise pixels inside the mask.
* `vlm_verify.py`: borderline boxes (and ceramics that are neither clearly çini nor clearly plain) are cropped with
  context, the box drawn in red, and Qwen3-VL-4B answers a yes/no (or cini/vase/neither) question.
* `label_loop.sh`: runs both passes every few minutes on the generating machine while generation is still running;
  `label_local.sh` does the same on another machine, pulling new images over rsync.
* `recheck.py`: when per-class thresholds are raised (sticky notes were taken for evidence markers, blank paper for
  letters), sends the boxes that were kept under the old thresholds to the VLM again and removes the rejected ones.
* `export.py`: builds `dataset/` with a stable 80/10/10 split, `data.yaml`, `report.json`, `REPORT.md` and
  per-class sanity grids in `dataset/sanity/`. In hard-negative scenes it keeps only context classes (person, umbrella,
  vase, framed picture); look-alikes found there (sticky notes, blank paper, calculators) are dropped, so most of these
  images keep empty label files.

```bash
python dataset_gen/label.py runs/case-run1 --sam sam3.pt
python dataset_gen/vlm_verify.py runs/case-run1
python dataset_gen/recheck.py runs/case-run1
python dataset_gen/export.py runs/case-run1 runs/case-run2 --out dataset
python dataset_gen/overlay.py runs/case-run1 --out runs/case-run1/overlay --review    # boxes drawn on images
```

⚠️ `dataset/images/` is not in git (it is large); the labels, report and sanity grids are. Regenerate the images with the
seeds above, or ask for the dataset archive.

### 3️⃣ Train with the Ultralytics CLI (`training/`)

Plain `yolo train`; the settings live in [`training/sherlock.yaml`](training/sherlock.yaml):

```bash
export ULTRALYTICS_API_KEY=<your key>       # optional: stream metrics live to Ultralytics Platform
yolo train cfg=training/sherlock.yaml model=yolo26n.pt name=sherlock-yolo26n
python training/report.py sherlock-py/sherlock-yolo26n --dataset dataset
```

📈 With `ULTRALYTICS_API_KEY` set, metrics stream live to Ultralytics Platform (project `sherlock-py`).

`report.py` is the only extra step. It saves what the CLI only prints, so the slides can draw it:

* 🧾 val and test mAP50, mAP50-95, precision, recall and per-class AP, in `metrics.json`
* 🖼️ the curves and confusion matrices, plus the ONNX export for the browser (class names live in its metadata, which
  `@ultralytics/yolo` reads)
* 🗝️ the live-demo picks: evidence photos, CCTV scenes, and wide scenes where the tiny key is missed at 640 but found
  with tiling, using the same tiling as the browser

Everything goes to `training/results/<name>/`.

🧳 **Packing for other devices.** The browser uses ONNX, but the same weights export for native apps and edge boxes:

| Where the detective goes | Format | Command |
| --- | --- | --- |
| 🔍 any browser tab (this repo) | ONNX + WebGPU | `yolo export model=best.pt format=onnx` |
| 📱 iPhone, iPad, Mac | CoreML | `yolo export model=best.pt format=coreml` |
| 🤖 Android phones | LiteRT | `yolo export model=best.pt format=litert` |
| 📹 Intel CPU or NPU next to a CCTV | OpenVINO | `yolo export model=best.pt format=openvino` |
| 🚓 NVIDIA Jetson or DGX | TensorRT | `yolo export model=best.pt format=engine` |

### 4️⃣ Build the deck data

```bash
python slides/build_assets.py --dataset dataset --results training/results/sherlock-yolo26n \
  --runs dataset_gen/runs/case-run1 dataset_gen/runs/case-run2
```

This writes `slides/js/data.js` (dataset numbers, metrics, curves, QR codes) and `slides/img/`, and copies the model to
`slides/models/`. The pose model is the pretrained `yolo26n-pose` exported with `YOLO("yolo26n-pose.pt").export(format="onnx")`.

## 📊 Results

Trained 120 epochs at 640 on 2,745 images; logged live to Ultralytics Platform (project `sherlock-py`).

| model | val mAP50 | val mAP50-95 | test mAP50 | test mAP50-95 | params | ONNX |
|---|---:|---:|---:|---:|---:|---:|
| yolo26n | 0.745 | 0.608 | 0.742 | 0.609 | 2.5M | 9.4 MB |
| yolo26s | 0.769 | 0.669 | 0.769 | 0.666 | 10.0M | 36.4 MB |

The deck uses yolo26n: it is the one that stays real-time in a browser tab. Per-class precision, recall and AP, curves and
confusion matrices are in `training/results/<name>/`; the dataset report is `dataset/REPORT.md`.

🗝️ **The plot twist:** at 640 px the whole-image pass misses the tiny key in wide 2 MP scenes. Cutting the image into
overlapping 640 px tiles (in the browser, same model) finds it, and the deck zooms in with a magnifying lens.

## 📜 License

[AGPL-3.0](LICENSE), the same license as Ultralytics YOLO.

## 🙏 Credits

`@ultralytics/yolo` (AGPL-3.0) is vendored in `slides/vendor/yolo` and ONNX Runtime Web (MIT) in `slides/vendor/ort`. Fonts: Playfair Display, EB Garamond, Special Elite,
JetBrains Mono (SIL Open Font License), self-hosted in `slides/fonts`. All scene images are synthetic.

<p align="center">🕯️ <i>Case closed.</i> 🕯️</p>
