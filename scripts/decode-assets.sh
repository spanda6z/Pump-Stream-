#!/usr/bin/env bash
# Optional helper if you store .b64 payloads
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/assets"

if [[ -f default_loop.mp4.b64 ]]; then
  base64 -d default_loop.mp4.b64 > default_loop.mp4
  echo "decoded default_loop.mp4"
elif ls default_loop.mp4.b64.part* >/dev/null 2>&1; then
  cat default_loop.mp4.b64.part* | base64 -d > default_loop.mp4
  echo "decoded default_loop.mp4 from parts"
fi

if [[ -f banner_640x360.png.b64 ]]; then
  base64 -d banner_640x360.png.b64 > banner_640x360.png
  echo "decoded banner_640x360.png"
elif ls banner_640x360.png.b64.part* >/dev/null 2>&1; then
  cat banner_640x360.png.b64.part* | base64 -d > banner_640x360.png
  echo "decoded banner_640x360.png from parts"
fi
