#!/bin/bash
# macOS 12+ / Apple Silicon. Uses system tools only.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
fail() { echo "$1" >&2; exit 1; }
get_value() { plutil -extract "$2" raw -o - "$1"; }
download() {
  curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 15 \
    --max-time 600 --retry 2 --max-filesize "$3" -o "$2" "$1"
}
asset_digest() {
  local count i hits=0 value=''
  count="$(get_value "$meta" assets)"
  for ((i=0;i<count;i++)); do
    if [[ "$(get_value "$meta" "assets.$i.name")" == "$1" ]]; then
      hits=$((hits+1))
      [[ "$(get_value "$meta" "assets.$i.state")" == uploaded ]] || return 1
      [[ "$(get_value "$meta" "assets.$i.browser_download_url")" == "$base/$1" ]] || return 1
      value="$(get_value "$meta" "assets.$i.digest")"
    fi
  done
  [[ "$hits" == 1 && "$value" =~ ^sha256:[a-f0-9]{64}$ ]] || return 1
  echo "${value#sha256:}"
}
check_release() {
  tag="$(get_value "$meta" tag_name)"
  [[ "$(get_value "$meta" draft)" == false && "$(get_value "$meta" prerelease)" == false &&
     "$tag" =~ ^v[1-9][0-9]*\.[0-9]+(\.[1-9][0-9]*)?$ ]] || fail 'No stable release with default setup.'
  base="https://github.com/ZEVIN17/PaperViz/releases/download/$tag"
  name="PaperViz-V${tag#v}-mac-arm64.dmg"
  expected="$(asset_digest "$name")" || fail 'Installer metadata invalid.'
  sums="$(asset_digest SHA256SUMS.txt)" || fail 'Missing release checksums.'
  version="${tag#v}"
  [[ "$version" == *.*.* ]] || version="$version.0"
}
verify_asset() {
  [[ "$(shasum -a 256 "$1" | cut -d' ' -f1)" == "$2" ]] || fail 'Release digest mismatch.'
}
check_app() {
  local plist="$1/Contents/Info.plist"
  [[ ! -L "$1" && -d "$1" && "$(get_value "$plist" CFBundleIdentifier)" == org.paperviz.community ]] || fail 'Unexpected application.'
  [[ "$(get_value "$plist" CFBundleShortVersionString)" == "$version" ]] || fail 'Unexpected application version.'
  codesign --verify --strict --deep "$1"
}
finish() {
  if [[ -d "$stage/mount" ]]; then
    hdiutil detach "$stage/mount" >/dev/null 2>&1 || true
    rmdir "$stage/mount" 2>/dev/null || return
  fi
  if [[ "$complete" != yes && -d "$stage/previous.app" && ! -e "$dest" ]]; then
    mv "$stage/previous.app" "$dest" || return
  fi
  if [[ "$complete" == yes || ! -e "$stage/previous.app" ]]; then
    rm -rf -- "$stage"
  fi
}
main() {
  [[ "$(uname -s)" == Darwin && "$(sysctl -n hw.optional.arm64)" == 1 && "$EUID" != 0 ]] || fail 'Requires macOS Apple Silicon and a user session.'
  [[ -z "${PV_HOME:-}" ]] || fail 'Run without a test profile.'
  dest="$HOME/Applications/PaperViz.app"
  if [[ ! -e "$dest" && -d /Applications/PaperViz.app ]]; then dest=/Applications/PaperViz.app; fi
  [[ ! -L "$dest" ]] || fail 'Linked application. No changes made.'
  if pgrep -x PaperViz >/dev/null; then fail 'PaperViz is open. No changes made.'; fi
  mkdir -p "$(dirname "$dest")"
  stage="$(mktemp -d "$(dirname "$dest")/.pv-install.XXXXXXXX")"
  complete=no
  trap finish EXIT
  meta="$stage/release.json"
  download https://api.github.com/repos/ZEVIN17/PaperViz/releases/latest "$meta" 2097152
  check_release
  if [[ -e "$dest" ]]; then
    [[ "$(get_value "$dest/Contents/Info.plist" CFBundleIdentifier)" == org.paperviz.community ]] || fail 'Destination occupied.'
    prior="$(get_value "$dest/Contents/Info.plist" CFBundleShortVersionString)"
    [[ "$prior" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail 'Unrecognized local version.'
    awk -v a="$prior" -v b="$version" 'BEGIN {split(a,x,"[.]");split(b,y,"[.]");for(i=1;i<=3;i++) if(x[i]+0!=y[i]+0)exit(x[i]+0>y[i]+0)}' || fail 'Newer application installed.'
  fi
  download "$base/SHA256SUMS.txt" "$stage/sums" 65536
  verify_asset "$stage/sums" "$sums"
  [[ "$(awk -v n="$name" '$2==n {print $1}' "$stage/sums")" == "$expected" ]] || fail 'Release checksums disagree.'
  download "$base/$name" "$stage/$name" 700000000
  verify_asset "$stage/$name" "$expected"
  mkdir "$stage/mount"
  hdiutil attach -readonly -nobrowse -mountpoint "$stage/mount" "$stage/$name" >/dev/null
  ditto "$stage/mount/PaperViz.app" "$stage/current.app"
  check_app "$stage/current.app"
  hdiutil detach "$stage/mount" >/dev/null
  rmdir "$stage/mount"
  if pgrep -x PaperViz >/dev/null; then fail 'PaperViz is open. No changes made.'; fi
  if [[ -e "$dest" ]]; then mv "$dest" "$stage/previous.app"; fi
  mv "$stage/current.app" "$dest"
  nonce="$(uuidgen | tr -d '-' | tr 'A-F' 'a-f')"
  receipt="$HOME/Library/Application Support/PaperViz/default-setup.json"
  if open -W -n "$dest" --args "--setup-defaults=$nonce" &&
     [[ -f "$receipt" && ! -L "$receipt" && "$(get_value "$receipt" nonce)" == "$nonce" &&
        "$(get_value "$receipt" version)" == "$version" && "$(get_value "$receipt" ok)" == true ]]; then
    complete=yes
    cat "$receipt"
    echo
  else
    if [[ -d "$stage/previous.app" ]] && ! pgrep -x PaperViz >/dev/null; then
      mv "$dest" "$stage/current.app"
      mv "$stage/previous.app" "$dest"
    fi
    fail 'PaperViz initialization could not be verified. Keep the library and review system prompts.'
  fi
}
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main; fi
