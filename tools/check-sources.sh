#!/usr/bin/env bash
# Locked source verification only: no product App, frontend bundle or engine build.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# -ne 0 ]]; then
    echo "Usage: tools/check-sources.sh" >&2
    exit 2
fi
python3 tools/check_sources_tests.py

npm run check:markdown
npm run check:tauri
npm test
npx --no-install tsc --noEmit
# Check authored workspace packages, not local SDK/vendor path dependencies.
cargo fmt -- --check
cargo test --workspace --exclude flaccompagnon --locked --offline
if command -v ffmpeg >/dev/null 2>&1; then
    cargo test -p flaccompagnon-core --locked --offline -- --ignored
fi
cargo clippy --workspace --exclude flaccompagnon --all-targets --locked --offline -- -D warnings
RUSTDOCFLAGS="-D warnings" cargo doc --workspace --exclude flaccompagnon --no-deps --locked --offline
echo "All source checks passed. App compilation, packaging and installed-engine coherence were not checked."
