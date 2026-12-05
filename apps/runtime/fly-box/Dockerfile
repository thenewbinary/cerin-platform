# syntax=docker/dockerfile:1.19

# Cerin Cloud Computer ("Box") image for Fly Machines.
#
# Runs `cerin agent` in the foreground under tini. On first boot, the backend
# passes CERIN_API_URL + one-time CERIN_JOIN_TOKEN in the Fly Machine env;
# `cerin agent` redeems the token and persists `device-credential.json` under
# CERIN_AGENT_HOME so subsequent Fly suspend/resume cycles reconnect cleanly.

FROM node:22-trixie-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl procps ripgrep tini bubblewrap socat unzip \
        bash coreutils util-linux git openssh-client jq \
        python3 python3-venv \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
        -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
        > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/* \
    && ln -s /usr/bin/python3 /usr/local/bin/python

# Pre-install supported agent CLIs so every cloud box boots ready to run.
RUN npm install -g \
        @anthropic-ai/claude-code \
        @openai/codex \
        opencode-ai \
        @google/gemini-cli \
    && npm cache clean --force

# Pre-warm OpenCode's @opencode-ai/plugin config deps and models.json cache at build time
# so fresh Boxes and new conversations never trigger OpenCode's concurrent background
# install mid-stream (which pins 100% CPU and allocates 1.5-3.9 GB RAM).
RUN OC_VER="$(opencode --version | tr -d '[:space:]')" \
    && mkdir -p /opt/cerin-opencode-seed/.config/opencode \
                /opt/cerin-opencode-seed/.cache/opencode \
                /opt/cerin-opencode-seed/.local/share/opencode \
                /opt/cerin-opencode-seed/.local/state/opencode \
    && printf '{"dependencies":{"@opencode-ai/plugin":"%s"}}\n' "$OC_VER" \
       > /opt/cerin-opencode-seed/.config/opencode/package.json \
    && npm --prefix /opt/cerin-opencode-seed/.config/opencode install --no-audit --no-fund \
    && printf '%s\n' '{"model":"cerin/auto","small_model":"cerin/fast","disabled_providers":["opencode"],"provider":{"cerin":{"npm":"@ai-sdk/openai-compatible","name":"Cerin AI","options":{"baseURL":"http://127.0.0.1:43119/v1","apiKey":"seed"},"models":{"auto":{"name":"Cerin Auto"},"fast":{"name":"Cerin Fast"}}}}}' \
       > /opt/cerin-opencode-seed/.config/opencode/opencode.json \
    && HOME=/opt/cerin-opencode-seed \
       XDG_CONFIG_HOME=/opt/cerin-opencode-seed/.config \
       XDG_CACHE_HOME=/opt/cerin-opencode-seed/.cache \
       XDG_DATA_HOME=/opt/cerin-opencode-seed/.local/share \
       XDG_STATE_HOME=/opt/cerin-opencode-seed/.local/state \
       OPENCODE_DISABLE_AUTOUPDATE=1 \
       opencode models >/dev/null \
    && rm -f /opt/cerin-opencode-seed/.config/opencode/opencode.json \
    && rm -rf /opt/cerin-opencode-seed/.local \
    && npm cache clean --force \
    && chown -R node:node /opt/cerin-opencode-seed \
    && mv /usr/local/bin/opencode /usr/local/bin/opencode-real

COPY --chmod=755 opencode-wrapper.sh /usr/local/bin/opencode

# Install the Cerin CLI binary (override CERIN_INSTALL_URL for staging mirrors).
ARG CERIN_INSTALL_URL=https://cerin.ai/install
RUN curl -fsSL "${CERIN_INSTALL_URL}" | CERIN_INSTALL_DIR=/usr/local/bin sh \
    && test -x /usr/local/bin/cerin

# Non-root workspace user (reuse uid/gid 1000 `node` home layout cleanly).
RUN mkdir -p /home/node/.local/share/cerin/agent /home/node/workspace \
    && chown -R node:node /home/node

COPY --chmod=755 entrypoint.sh /usr/local/bin/cerin-fly-box-entrypoint.sh
COPY --chmod=755 cerin-model-proxy.mjs /usr/local/bin/cerin-model-proxy.mjs

USER node
WORKDIR /home/node/workspace
ENV HOME=/home/node
ENV CERIN_AGENT_HOME=/home/node/.local/share/cerin/agent
ENV PATH="/home/node/.local/bin:/usr/local/bin:${PATH}"

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/cerin-fly-box-entrypoint.sh"]
