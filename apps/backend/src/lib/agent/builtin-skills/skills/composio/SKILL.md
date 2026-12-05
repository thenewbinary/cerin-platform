---
name: composio
description: Discover and run tools on connected Composio business apps (Mercury, Stripe, QuickBooks, etc.).
---

# Composio Connected Business Apps

Use this skill whenever the conversation has a connected Composio personal connector (`composio:<toolkit>`, for example `composio:mercury_mcp`, `composio:quickbooks`, `composio:stripe`, `composio:hubspot`, `composio:salesforce`, `composio:xero`, `composio:instagram`, `composio:twitter`).

These connections do **not** vend raw OAuth tokens. Always discover available tools and execute them through Cerin's authenticated proxy endpoints using the scripts below.

## 1. Discover Available Tools

```bash
bash skills/composio/scripts/tools.sh <teamId> <providerId> [query]
```

Examples:

```bash
bash skills/composio/scripts/tools.sh "$TEAM_ID" composio:mercury_mcp
bash skills/composio/scripts/tools.sh "$TEAM_ID" composio:mercury_mcp accounts
bash skills/composio/scripts/tools.sh "$TEAM_ID" composio:quickbooks invoice
```

Returns JSON with the exact tool `slug` names and their input parameter schemas.

## 2. Execute a Tool

```bash
bash skills/composio/scripts/execute.sh <teamId> <TOOL_SLUG> ['<arguments JSON>']
```

Example:

```bash
bash skills/composio/scripts/execute.sh "$TEAM_ID" MERCURY_MCP_GET_ACCOUNTS '{}'
```

If the user has multiple accounts connected for the same service, set `COMPOSIO_CONNECTION_ID=<connectionId>` before running `execute.sh` (and ask the user which account to use if ambiguous).

## Rules

1. Always check connected Composio connectors listed in your credentials or `list_credentials` before claiming a service (such as Mercury, QuickBooks, Stripe, etc.) is not connected.
2. For list/transaction tools (e.g. `MERCURY_MCP_LIST_TRANSACTIONS`), inspect input parameters with `tools.sh` first, pass date-range / `limit` filters (avoid empty `{}`), and redirect or pipe large JSON responses to `python3`/`jq` rather than dumping raw pages to stdout where shell output truncates.
3. Never call `personal-credentials/composio:*/token` — Composio connectors have no raw token.
4. Never print tokens or raw credential headers.
