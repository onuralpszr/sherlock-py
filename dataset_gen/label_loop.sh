#!/bin/bash
# Label a generation run while it is still growing: SAM 3 pass, then the VLM check, every few minutes.
# Usage: ./label_loop.sh runs/dgx1 [gen_log]   (stops once the generator log says nothing new for 15 min and all images are labelled)
RUN=$1
cd "$(dirname "$0")"
while true; do
  HF_HUB_OFFLINE=1 .venv/bin/python label.py "$RUN" --sam sam3.pt 2>&1 | grep -v WARNING | tail -1
  HF_HUB_OFFLINE=1 .venv/bin/python vlm_verify.py "$RUN" 2>&1 | tail -1
  n_img=$(wc -l < "$RUN/meta.jsonl"); n_lab=$(wc -l < "$RUN/label.jsonl")
  echo "$(date +%T) images $n_img labelled $n_lab"
  if [ -n "$2" ] && [ "$n_img" = "$n_lab" ] && [ $(( $(date +%s) - $(stat -c %Y "$2") )) -gt 900 ]; then echo done; break; fi
  sleep 300
done
