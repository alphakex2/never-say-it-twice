#!/usr/bin/env bash
# Derives the no-plugin control launcher from ./try-plugin: the same environment (auto memory off, claude.ai
# connectors off, CLAUDE_CODE_PLUGIN_DIRS unset) and the same --setting-sources project,local, with ONLY the
# `--plugin-dir "$repo/solution"` argument removed. Writes evidence/step09/try-control and its diff.
set -euo pipefail
cd "$(dirname "$0")/../.."
sed 's| --plugin-dir "\$repo/solution"||' try-plugin > evidence/step09/try-control
chmod +x evidence/step09/try-control
diff try-plugin evidence/step09/try-control > evidence/step09/try-control.diff || true
[ "$(grep -c '^[<>]' evidence/step09/try-control.diff)" = 2 ] || { echo "expected exactly one changed line"; exit 1; }
cat evidence/step09/try-control.diff
