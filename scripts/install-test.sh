#!/bin/bash
set -euo pipefail
version="$(node -p 'require("./package.json").version')"
label="$(node -p 'require("./desktop/version-label.cjs")(require("./package.json").version)')"
image="${1:-release/PaperViz-$label-mac-arm64.dmg}"
target="${2:-tmp/installed}"
mkdir -p "$target" "$PWD/tmp"
mount="$(mktemp -d "$PWD/tmp/mount.XXXXXX")"
# The OS can hold a read-only image briefly during a parallel install or after detach.
for attempt in 1 2 3 4 5; do
  if hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"; then break; fi
  if [[ "$attempt" == 5 ]]; then rmdir "$mount" || true; exit 1; fi
  sleep "$attempt"
done
trap 'hdiutil detach "$mount"; rmdir "$mount"' EXIT
test ! -e "$target/PaperViz.app"
ditto "$mount/PaperViz.app" "$target/PaperViz.app"
codesign --verify --strict --deep --verbose "$target/PaperViz.app"
shasum -a 256 "$target/PaperViz.app/Contents/Resources/app.asar"
