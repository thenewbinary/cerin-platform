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

# Configure Cerin Managed Models (`cerin/auto`, `cerin/fast`, `cerin/pro`, `cerin/coder`)
# via the local loopback proxy so OpenCode reads the latest rotated CERIN_TOKEN
# from OPENAB_CREDENTIALS_DIR on every request without exposing upstream keys.
if [ -n "${CERIN_TEAM_ID:-}" ] && [ -n "${CERIN_USER_ID:-}" ]; then
  umask 077
  CERIN_MODEL_PROXY_PORT="${CERIN_MODEL_PROXY_PORT:-43119}"
  CERIN_MODEL_PROXY_SECRET="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
  export CERIN_MODEL_PROXY_PORT CERIN_MODEL_PROXY_SECRET
  node /usr/local/bin/cerin-model-proxy.mjs --write-config
  node /usr/local/bin/cerin-model-proxy.mjs &
  unset CERIN_MODEL_PROXY_SECRET
fi

exec cerin agent
