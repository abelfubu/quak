#!/usr/bin/env bash
set -euo pipefail

for app in "Quak DB" "Quak GH" "Quak Review"; do
  bundle="/Applications/$app.app"
  test -d "$bundle" || { echo "Missing $bundle" >&2; exit 1; }
  test ! -d "$bundle/$app.app" || { echo "Nested app bundle in $bundle" >&2; exit 1; }
  codesign --verify --deep --strict "$bundle"
  if xattr -p com.apple.quarantine "$bundle" >/dev/null 2>&1; then
    echo "Quarantine attribute remains on $bundle" >&2
    exit 1
  fi
  echo "Verified $bundle"
done
