#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || ! -f $1 ]]; then
  printf 'Usage: %s <FlacCompagnon DMG>\n' "$0" >&2
  exit 1
fi

mount_dir=$(mktemp -d "${TMPDIR:-/tmp}/flaccompagnon-dmg.XXXXXX")
attached=false
cleanup() {
  if [[ $attached == true ]]; then
    hdiutil detach "$mount_dir" >/dev/null
  fi
  rmdir "$mount_dir"
}
trap cleanup EXIT

hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mount_dir" "$1"
attached=true
# Inspect the bundle users receive, since packaging can invalidate a signature.
codesign --verify --deep --strict --verbose=2 "$mount_dir/FlacCompagnon.app"
