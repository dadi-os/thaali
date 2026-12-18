#!/usr/bin/env bash
# Lays out the codec CEF build (magnetite-cef: official CEF plus H.264, AAC and HEVC) in the
# directory the Tauri CEF runtime reads through CEF_PATH, and prints that path.
#
#   export CEF_PATH="$(scripts/cef-codec.sh)"
#
# macOS arm64 only for now. The archive is verified against the sha256 below before use.
set -euo pipefail

TAG="156.0.31-25"
NAME="cef_binary_156.0.31+ge603d97+chromium-156.0.8078.152_macosarm64_minimal"
SHA256="1dc9507ee9e242738a335ba0fa9316f71b574048b2c309cd3178c76e49c3cc6a"
ROOT="${DADI_CEF_CACHE:-$HOME/Library/Caches/dadi-cef}"
DEST="$ROOT/$TAG"

if [ ! -f "$DEST/archive.json" ]; then
  tmp="$ROOT/dl"
  mkdir -p "$tmp"
  gh release download "$TAG" -R magnetite-browser/magnetite-cef -p "$NAME.tar.bz2" -D "$tmp" --clobber >&2
  echo "$SHA256  $tmp/$NAME.tar.bz2" | shasum -a 256 -c - >&2
  rm -rf "$tmp/x" "$DEST"
  mkdir -p "$tmp/x"
  tar xjf "$tmp/$NAME.tar.bz2" -C "$tmp/x"
  mv "$tmp/x/$NAME/Release" "$DEST"
  for f in CMakeLists.txt cmake include libcef_dll CREDITS.html; do mv "$tmp/x/$NAME/$f" "$DEST/$f"; done
  printf '{"type":"minimal","name":"%s","sha1":""}\n' "$NAME" > "$DEST/archive.json"
  rm -rf "$tmp"
fi
echo "$DEST"
