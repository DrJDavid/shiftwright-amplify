#!/usr/bin/env bash
# Copy the schedule engine, rule checker, shared models and labor-law data from the
# original Shiftwright repo (github.com/DrJDavid/shiftwright) into solver/src.
#
# These folders are vendored, not edited here: change them upstream and run this again.
# The commit they came from is written to solver/src/VENDORED_FROM.
set -euo pipefail

SRC="${1:-$HOME/Development/shiftwright}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$HERE/src"

copy() {  # copy <from> <to>, without caches
  rm -rf "$2"
  mkdir -p "$2"
  rsync -a --exclude '__pycache__' --exclude '*.pyc' "$1/" "$2/"
}

copy "$SRC/packages/engine/src/shiftwright_engine"       "$DEST/shiftwright_engine"
copy "$SRC/packages/validator/src/shiftwright_validator" "$DEST/shiftwright_validator"
copy "$SRC/data/laws/src/shiftwright_laws"               "$DEST/shiftwright_laws"

# contracts/src/shiftwright_contracts/models.py is a symlink upstream: copy the real file.
rm -rf "$DEST/shiftwright_contracts"
mkdir -p "$DEST/shiftwright_contracts"
cp "$SRC/contracts/src/shiftwright_contracts/__init__.py" "$DEST/shiftwright_contracts/"
cp -L "$SRC/contracts/models.py" "$DEST/shiftwright_contracts/models.py"

# The cited law files the resolver reads (SHIFTWRIGHT_LAWS_DIR points here).
rm -rf "$DEST/laws"
mkdir -p "$DEST/laws"
cp "$SRC/data/laws/federal.json" "$DEST/laws/"
rsync -a "$SRC/data/laws/states" "$SRC/data/laws/cities" "$DEST/laws/"

# One store and its scenario, for the solver's tests.
mkdir -p "$HERE/tests/fixtures"
cp "$SRC/packages/scenarios/fixtures/demo_store.json" "$HERE/tests/fixtures/"

echo "$(git -C "$SRC" rev-parse HEAD) $(git -C "$SRC" log -1 --format=%cs)" > "$DEST/VENDORED_FROM"
echo "Vendored from $(cat "$DEST/VENDORED_FROM")"
