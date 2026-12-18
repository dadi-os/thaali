#!/usr/bin/env bash
# Lays out the codec CEF build (magnetite-cef: official CEF plus H.264, AAC and HEVC) in the
# directory the Tauri CEF runtime reads through CEF_PATH, and prints that path.
#
#   export CEF_PATH="$(scripts/cef-codec.sh)"
#
# macOS arm64, Linux x86_64 and Windows x86_64. The archive is verified against the sha256
# pinned below before it is unpacked; a mismatch stops the script.
set -euo pipefail

TAG="156.0.31-25"
BASE="cef_binary_156.0.31+ge603d97+chromium-156.0.8078.152"

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    PLATFORM="macosarm64"; SHA256="1dc9507ee9e242738a335ba0fa9316f71b574048b2c309cd3178c76e49c3cc6a" ;;
  Linux-x86_64)
    PLATFORM="linux64"; SHA256="0952aa469e7122bfcb50a0b8663d485c86e9e02368b0685244fa4c516ea9b8d4" ;;
  MINGW*-x86_64|MSYS*-x86_64|CYGWIN*-x86_64)
    PLATFORM="windows64"; SHA256="d8d23df7260677c2482cf477c9cb1aaa54335e04bb35565ad481eb4610d7ce50" ;;
  *)
    echo "cef-codec.sh: no codec CEF build is pinned for $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac

NAME="${BASE}_${PLATFORM}_minimal"
if [ "$(uname -s)" = Darwin ]; then DEFAULT_ROOT="$HOME/Library/Caches/dadi-cef"; else DEFAULT_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/dadi-cef"; fi
ROOT="${DADI_CEF_CACHE:-$DEFAULT_ROOT}"
DEST="$ROOT/$TAG-$PLATFORM"

check() {
  if command -v sha256sum >/dev/null 2>&1; then echo "$SHA256  $1" | sha256sum -c - >&2; else echo "$SHA256  $1" | shasum -a 256 -c - >&2; fi
}

if [ ! -f "$DEST/archive.json" ]; then
  tmp="$ROOT/dl-$PLATFORM"
  rm -rf "$tmp"
  mkdir -p "$tmp/x"
  url="https://github.com/magnetite-browser/magnetite-cef/releases/download/$TAG/${NAME//+/%2B}.tar.bz2"
  curl --fail --location --retry 3 --silent --show-error -o "$tmp/$NAME.tar.bz2" "$url" >&2
  check "$tmp/$NAME.tar.bz2"
  tar xjf "$tmp/$NAME.tar.bz2" -C "$tmp/x"
  rm -rf "$DEST"
  mkdir -p "$DEST"
  # macOS keeps its resources inside the framework; Linux and Windows ship them beside the library.
  cp -R "$tmp/x/$NAME/Release/." "$DEST/"
  if [ -d "$tmp/x/$NAME/Resources" ]; then cp -R "$tmp/x/$NAME/Resources/." "$DEST/"; fi
  for f in CMakeLists.txt cmake include libcef_dll CREDITS.html; do cp -R "$tmp/x/$NAME/$f" "$DEST/$f"; done
  printf '{"type":"minimal","name":"%s","sha1":""}\n' "$NAME" > "$DEST/archive.json"
  rm -rf "$tmp"
fi
echo "$DEST"
