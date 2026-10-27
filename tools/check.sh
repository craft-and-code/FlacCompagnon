#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# -eq 1 && "$1" == "--sources-only" ]]; then
    exec bash tools/check-sources.sh
fi
echo "Usage: tools/check.sh --sources-only" >&2
exit 2
