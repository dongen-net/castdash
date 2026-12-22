#!/bin/sh
# Install git hooks for automatic APM reinstall on pull/merge.
# Run once after cloning: sh scripts/setup-hooks.sh

set -e

HOOK_DST=".git/hooks"

if [ ! -d "$HOOK_DST" ]; then
  echo "Error: .git/hooks not found. Run this from the repo root." >&2
  exit 1
fi

HOOK_SRC="hooks"
if [ ! -d "$HOOK_SRC" ]; then
  HOOK_SRC="scripts/../hooks"
fi

if [ ! -d "$HOOK_SRC" ]; then
  echo "Error: hooks directory not found." >&2
  exit 1
fi

for hook in "$HOOK_SRC"/*; do
  name=$(basename "$hook")
  dest="$HOOK_DST/$name"

  if [ -f "$dest" ] && ! grep -q "\[apm\]" "$dest" 2>/dev/null; then
    echo "Warning: $dest already exists and was not created by this script — skipping."
    continue
  fi

  cp "$hook" "$dest"
  chmod +x "$dest"
  echo "Installed $name → $dest"
done

echo "Done. Git hooks are active."
