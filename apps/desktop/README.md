# Cerin

Electron desktop app for Cerin — multi-cloud BYOS infra control plane.

## Releases

Desktop releases are published in
[cerin-desktop-releases](https://github.com/thenewbinary/cerin-desktop-releases/releases).

## Develop

Run the complete local development environment from the repository root:

```bash
bun run dev
```

The launcher starts the local stack, backend, runtime, and Electron Desktop.
It configures the backend URL and gives each worktree an isolated Desktop
profile, sign-in, ports and single-instance lock, so multiple worktrees can run
side by side (see [Parallel instances](../../README.md#parallel-instances)).
Each profile has its own login state. Do not launch Desktop separately.

### Computer Use with local Codex

Local Codex automatically exposes `cua_repl` when the OpenAI App has installed
an enabled `unified-computer-use` MCP manifest in the owner's Codex plugin cache.
It uses the App's existing runtime, so that App and its Computer Use permissions
must remain available; Cerin does not download or install Computer Use itself.
New or resumed conversations discover the installed runtime automatically.

The agent keeps its isolated Codex home. Only the CUA server is imported, not
the owner's other MCP servers, config or plugins. Codex supplies native turn
metadata and routes App access prompts through the existing permission flow.
On macOS the native service socket uses the OS user's home rather than the
conversation's shell home. Users without a usable CUA installation can continue
using local Codex normally.

Other runtimes, including cloud ones, reach a Mac or a Windows computer through
the `local_cua` tool, with or without the App. A call with `tool` runs one tool
of the [Cua Driver](https://github.com/trycua/cua) (MIT) that the macOS and
Windows bundles ship (`cua-driver.exe` on Windows), pinned in
`local-runtime/prepare.mjs`. On macOS, Desktop starts it embedded, so macOS
answers it with Cerin's own Screen Recording and Accessibility grants and
shows no second app. Under the CLI it uses the grants of whatever macOS holds
responsible for the CLI, its terminal or, under launchd, its own runtime, like
the commands `local_exec` runs. Windows has no such grants, so there the driver
is never embedded and Cerin asks for none. A call with `code` runs the App's `cua_repl` on the Mac for the
conversation, started through the App's own `codex` because Computer Use only
answers a caller whose parent OpenAI signed. Desktop relays each call over the
device tunnel; approval prompts appear as the conversation's approval card, and
an app allowed once stays allowed for that conversation.

The workspace's own browser tabs need no Computer Use: the `local_browser`
tool lists them, opens and navigates pages, runs JavaScript in a page and takes
screenshots, through each tab's `webContents` (`local-runtime/browser-tabs.ts`).
It is gated like `local_exec` — the owner's own conversations, on a selected
device with local exec allowed — and opens no debugging port.

### Box desktops

On a Linux Box every conversation gets a `cerin-desktop` MCP server
(`local-runtime/desktop-session.mjs`). It claims a display from the pool on its
first tool call, not when the session starts. Agents open apps from the XFCE
panel's launchers; their desktop guidance is in the backend runtime prompt, so a
Box's `AGENTS.md` needs none. A Box starts from instabox's `agent-browser`
template, and its install adds grok and the newest CLI, which fetches the
newest runtime bundle, so nothing is built or kept by hand.

## Local production build (unsigned)

```bash
pnpm electron:build
open release/mac-arm64/Cerin.app
```

The unsigned `.app` works on the build machine, but macOS Gatekeeper will block
it on other users' machines. Use the signed release flow below for distribution.

## macOS releases and auto-update

The app checks the stable public feed at startup and every five minutes. It can
restart into a downloaded update after ten idle minutes when no local task is
running. Auto-install is enabled by default and can be disabled under Settings →
Updates.

macOS arm64 release setup, draft and publish commands, signing requirements, and
artifact rules are in the central [release guide](../../docs/releases.md#desktop).
The first corrected installation must be installed once because 0.137.2 has no
packaged `app-update.yml`; later versions use the feed.

## macOS auto-sleep prevention

In **Settings → Local agent**, choose **Prevent Mac auto-sleep**:

- **Off** (default): follow your macOS sleep settings.
- **While local tasks are running**: keep the Mac awake during pending agent
  prompts, remote command/Computer Use streams, and open remote terminals.
  Approval waits count as part of an unfinished prompt; an idle conversation or
  a control/file connection does not. All tasks must finish before the assertion
  is released. Closing a stream or disconnecting clears its tracked activity.
- **While signed in to Cerin**: stay awake to receive new work, even while idle.

**Only while connected to power** is enabled by default. Battery/power changes
apply immediately. Preferences are stored in this Mac's Desktop app data, rather
than your team or account settings. Signing out or quitting releases the sleep
assertion. Closing a window keeps the policy only if Cerin remains running.

The display may turn off and the screen may lock. This prevents **idle system
sleep**; it does not guarantee operation with the lid closed, after choosing Sleep,
or during low-battery shutdown. Keeping a computer awake increases energy use.

### Verification on macOS

Use `pmset -g assertions` to inspect Cerin's `PreventUserIdleSystemSleep`
assertion (Electron may label it `NoIdleSleepAssertion`). Confirm it appears in host mode while signed in, disappears in Off
mode/on sign-out/quit, and follows the power condition. In task mode, test two
concurrent prompts and a failed/cancelled prompt, approval waits, a remote terminal,
and a tunnel disconnect. Confirm an idle conversation alone adds no assertion.
Lock the screen or let the display turn off, then verify a task continues and new
work reaches the host in host mode. Repeat on a MacBook and a desktop Mac, noting
the macOS version; reconnect the power supply and restart the app to check the
saved preferences. Do not use forced system sleep to test idle-sleep prevention.
