#!/usr/bin/env bash
set -euo pipefail

export HOME="${HOME:-/home/node}"
export CERIN_AGENT_HOME="${CERIN_AGENT_HOME:-$HOME/.local/share/cerin/agent}"
mkdir -p "$CERIN_AGENT_HOME" "$HOME/workspace"

# Once this Fly Machine has joined Cerin and persisted `device-credential.json`,
# drop the one-time join token so Fly suspend/resume cycles reconnect using the
# saved device credential instead of re-attempting token redemption.
if [ -f "$CERIN_AGENT_HOME/device-credential.json" ]; then
  unset CERIN_JOIN_TOKEN
fi

if [ -z "${CERIN_API_URL:-}" ]; then
  echo "cerin-fly-box: CERIN_API_URL is required" >&2
  exit 1
fi

exec cerin agent
