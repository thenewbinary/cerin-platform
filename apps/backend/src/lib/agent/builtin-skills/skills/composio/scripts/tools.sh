#!/usr/bin/env bash
# Lists available tools for one connected Composio provider (`composio:<toolkit>`).
set -euo pipefail
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: tools.sh <teamId> <composio:toolkit> [query]" >&2
  exit 2
fi
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
team_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1")"
qs="$(python3 -c 'import sys, urllib.parse; params = {"providerId": sys.argv[1], "limit": "50"}; params.update({"query": sys.argv[2]} if sys.argv[2] else {}); print(urllib.parse.urlencode(params))' "$2" "${3:-}")"
exec bash "$script_dir/../../_runtime/scripts/cerin-api.sh" GET "/teams/${team_enc}/composio/tools?${qs}"
