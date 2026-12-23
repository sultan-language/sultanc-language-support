#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 /path/to/sultanc" >&2
  exit 2
fi

SULTANC_ROOT=$(cd "$1" && pwd)
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

[[ -f "$SULTANC_ROOT/tools/generate/registry/token_registry.def" ]] || {
  echo "$SULTANC_ROOT is not a SultanC checkout" >&2
  exit 1
}

python3 "$HERE/tools/generate-syntax.py" \
  "$SULTANC_ROOT" \
  --surface "$HERE/metadata/syntax-surface.json" \
  --grammar "$HERE/grammars/sultanc.tmLanguage.json"

python3 "$HERE/tests/verify_language_support.py"
echo "SultanC language-support assets synchronized from compiler-owned registries."
