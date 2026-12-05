#!/usr/bin/env bash
set -euo pipefail

# Ensure every OpenCode invocation (including fresh Cerin Boxes and brand-new
# per-conversation session homes) starts with pre-warmed @opencode-ai/plugin
# dependencies and models.json cache. Without these present before the first
# turn, OpenCode triggers a concurrent background install that pins 100% CPU
# and allocates 1.5-3.9 GB RAM mid-stream.
SEED="/opt/cerin-opencode-seed"
CFG_DIR="${XDG_CONFIG_HOME:-${HOME:-/home/node}/.config}/opencode"
CACHE_BASE="${XDG_CACHE_HOME:-${HOME:-/home/node}/.cache}"

if [ -d "$SEED/.config/opencode/node_modules" ] && [ ! -e "$CFG_DIR/node_modules" ]; then
  mkdir -p "$CFG_DIR" 2>/dev/null || true
  [ -f "$CFG_DIR/package.json" ] || cp -f "$SEED/.config/opencode/package.json" "$CFG_DIR/package.json" 2>/dev/null || true
  [ -f "$CFG_DIR/package-lock.json" ] || cp -f "$SEED/.config/opencode/package-lock.json" "$CFG_DIR/package-lock.json" 2>/dev/null || true
  ln -sfn "$SEED/.config/opencode/node_modules" "$CFG_DIR/node_modules" 2>/dev/null || true
fi

if [ -d "$SEED/.cache/opencode" ] && [ ! -e "$CACHE_BASE/opencode" ]; then
  mkdir -p "$CACHE_BASE" 2>/dev/null || true
  ln -sfn "$SEED/.cache/opencode" "$CACHE_BASE/opencode" 2>/dev/null || true
fi

export OPENCODE_DISABLE_MODELS_FETCH="${OPENCODE_DISABLE_MODELS_FETCH:-1}"
exec /usr/local/bin/opencode-real "$@"
