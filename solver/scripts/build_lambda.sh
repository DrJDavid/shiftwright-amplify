#!/usr/bin/env bash
# Build the Lambda bundle in solver/build/lambda without Docker: uv downloads the Linux arm64
# wheels for Python 3.12 (manylinux_2_28: the python3.12 runtime is Amazon Linux 2023, glibc 2.34), then the solver's own code is copied in.
# Lambda allows 250 MB unzipped; this checks the size before CDK zips it.
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$HERE/build/lambda"
LIMIT_MB=240

rm -rf "$OUT"
mkdir -p "$OUT"

# Versions come from the lock file, so the Lambda runs what the tests ran.
uv export --project "$HERE" --frozen --no-dev --no-hashes --no-emit-project -q -o "$HERE/build/requirements.txt"
uv pip install -q \
  --python-version 3.12 \
  --python-platform aarch64-manylinux_2_28 \
  --only-binary=:all: \
  --target "$OUT" \
  -r "$HERE/build/requirements.txt"

rsync -a --exclude '__pycache__' --exclude '*.pyc' "$HERE/src/" "$OUT/"

# Trim what never runs on Lambda.
find "$OUT" -type d \( -name '__pycache__' -o -name 'tests' -o -name 'test' \) -prune -exec rm -rf {} +
find "$OUT" -name '*.pyi' -delete
rm -rf "$OUT"/bin

SIZE_MB=$(du -sm "$OUT" | cut -f1)
echo "Lambda bundle: $OUT (${SIZE_MB} MB unzipped)"
if [ "$SIZE_MB" -gt "$LIMIT_MB" ]; then
  echo "Too big for Lambda (limit 250 MB unzipped)." >&2
  exit 1
fi
