#!/usr/bin/env bash
# Decode base64 asset payloads into binary files under assets/
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/assets"

decode_one() {
  local b64="$1"
  local out="$2"
  if [[ ! -f "$b64" ]]; then
    echo "skip (missing): $b64"
    return 0
  fi
  base64 -d "$b64" > "$out"
  echo "wrote $out ($(wc -c < "$out") bytes)"
}

# Single-file payloads
if [[ -f default_loop.mp4.b64 ]]; then
  decode_one default_loop.mp4.b64 default_loop.mp4
fi

# Banner may be split into parts
if [[ -f banner_640x360.png.b64 ]]; then
  decode_one banner_640x360.png.b64 banner_640x360.png
elif ls banner_640x360.png.b64.part* >/dev/null 2>&1; then
  cat banner_640x360.png.b64.part* | base64 -d > banner_640x360.png
  echo "wrote banner_640x360.png ($(wc -c < banner_640x360.png) bytes) from parts"
fi

echo "Done. Binaries ready in assets/"
