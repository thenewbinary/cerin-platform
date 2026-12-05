#!/usr/bin/env bash
# Downloads an attachment returned by composio.sh (via `_cerinDownload.handleId`) through Cerin's
# authenticated backend proxy, avoiding direct sandbox TLS/network stalls against external storage.
set -euo pipefail
if [[ -n "${OPENAB_CREDENTIALS_DIR:-}" ]]; then
  CERIN_TOKEN=$(cat "$OPENAB_CREDENTIALS_DIR/CERIN_TOKEN" 2>/dev/null || true)
  export CERIN_TOKEN
fi

if [ "$#" -ne 3 ]; then
  echo "Usage: download-attachment.sh <teamId> <handleId> <outputPath>" >&2
  exit 2
fi
if [ -z "${CERIN_TOKEN:-}" ]; then
  echo "CERIN_TOKEN is not set; this only works inside a Cerin agent conversation" >&2
  exit 1
fi

base="${CERIN_BACKEND_URL:-${CERIN_API_URL:-https://api.cerin.ai}}"
team_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1")"
handle_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$2")"
out="$3"

mkdir -p "$(dirname "$out")"
curl -sS --fail-with-body --connect-timeout 15 --max-time 75 --retry 2 --retry-delay 1 \
  -H @<(printf 'Authorization: Bearer %s\n' "${CERIN_TOKEN}") \
  -o "$out" \
  "${base%/}/teams/${team_enc}/composio/downloads/${handle_enc}"
echo "Saved attachment to $out ($(wc -c < "$out" | tr -d ' ') bytes)"
