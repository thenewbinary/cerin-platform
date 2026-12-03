#!/usr/bin/env bash
# Executes one tool through the session owner's connected Composio account.
set -euo pipefail
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: execute.sh <teamId> <TOOL_SLUG> ['<arguments JSON>']" >&2
  exit 2
fi
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
team_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1")"
body="$(python3 -c 'import json, sys; b = {"tool": sys.argv[1], "arguments": json.loads(sys.argv[2])}; b.update({"connectionId": sys.argv[3]} if sys.argv[3] else {}); print(json.dumps(b))' "$2" "${3:-{\}}" "${COMPOSIO_CONNECTION_ID:-}")"
exec bash "$script_dir/../../_runtime/scripts/cerin-api.sh" POST "/teams/${team_enc}/composio/execute" "$body"
