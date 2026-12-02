#!/bin/bash
# Label on this machine while the GPU boxes only generate: pull new images and meta.jsonl, then SAM 3 + VLM passes.
# Usage: ./label_local.sh host1:path/runs/dgx1 host2:path/runs/dgx2 ...   (runs land in ./runs/<name>)
cd "$(dirname "$0")"
PY=../.venv/bin/python
while true; do
  for src in "$@"; do
    name=$(basename "$src")
    rsync -a --include="images/***" --include="meta.jsonl" --exclude="*" "$src/" "runs/$name/"
    HF_HUB_OFFLINE=1 $PY label.py "runs/$name" --sam sam3.pt 2>&1 | grep -v WARNING | tail -1
    HF_HUB_OFFLINE=1 $PY vlm_verify.py "runs/$name" 2>&1 | tail -1
    echo "$(date +%T) $name images $(wc -l < runs/$name/meta.jsonl) labelled $(wc -l < runs/$name/label.jsonl)"
  done
  sleep 120
done
