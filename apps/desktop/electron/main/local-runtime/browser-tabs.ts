import path from 'node:path'

import { app, BrowserWindow } from 'electron'

import { raiseWindow } from '../../window-raise.ts'
import { extensionHost } from '../browser-extensions/host.ts'
import { browserRuntime, defaultBrowserProfileId } from '../browser-profiles/runtime.ts'
import { isAppQuitting } from '../window-session.ts'

import { saveDownloadsOf, withDownloadNews } from './agent-downloads.ts'
import { handBack } from './browser-hand-back.ts'
import { LOAD_TIMEOUT_MS, loaded, onPage, unthrottled } from './browser-tab-page.ts'
import { startRecording, stopRecording } from './browser-recording.ts'
import { openVideoWindow } from './browser-video-window.ts'
import { failed } from './cua-host.ts'
import { closeDockTab, dockMirrorOf, focusDockTab, openDockTab } from './dock-mirror.ts'
import { proxyFetch } from './dock-proxy.ts'
import { showDownloadNotice } from './download-notice.ts'

import type { BrowserCall } from './browser-stream.ts'
import type { CuaToolResult } from './cua-host.ts'
import type { BrowserProfileRuntime } from '../browser-profiles/runtime.ts'
import type { WebContents } from 'electron'

const isHttp = (url: string | undefined): url is string =>
  url !== undefined && /^https?:\/\//i.test(url)

const PROFILE_ID =
  /^(?:default|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/u

const isBrowserProfileId = (value: unknown): value is string =>
  typeof value === 'string' && PROFILE_ID.test(value)

const text = (value: unknown): CuaToolResult => ({
  content: [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2),
    },
  ],
})

/**
 * The page size of an agent's tab, whatever the user's screen or dock: sites lay
 * out for a desktop, and the page is captured in full.
 */
const VIEWPORT = { width: 1440, height: 900 }

/**
 * Each tab an agent's `open` created, with its conversation, so one
 * conversation never drives another's; and its window, hidden unless the user
 * is shown it (`show`). The page is the window's own: a hidden window paints it
 * for a capture, where a view inside one has nothing to capture.
 */
const tabs = new Map<
  WebContents,
  {
    conversation: string
    profile: BrowserProfileRuntime
    window: BrowserWindow
    opener?: WebContents
  }
>()

/** The browser tabs this conversation opened. */
function browserTabs(conversation: string): WebContents[] {
  return [...tabs].flatMap(([contents, tab]) =>
    tab.conversation === conversation ? [contents] : [],
  )
}

/**
 * Makes `window` one of `conversation`'s tabs. A popup its page opens is one too,
 * hidden with it (webview-guard.ts), so the agent drives it like any tab and it
 * comes on screen with its opener.
 */
function track(
  window: BrowserWindow,
  conversation: string,
  profile: BrowserProfileRuntime,
  opener?: WebContents,
): void {
  const contents = window.webContents

  tabs.set(contents, { conversation, profile, window, opener })
  // Its downloads are saved with no save dialog, which the agent could not answer, where the
  // person looks for downloads, and a notice in the window tells them.
  saveDownloadsOf(
    contents,
    conversation,
    () => profile.downloadDir,
    (file, state) => showDownloadNotice(window, file, state),
  )
  // Never shown just to hide again: a window flashed this way may never paint, so its page can
  // never be captured (#4305).
  window.once('ready-to-show', () => window.setOpacity(1))
  extensionHost(profile.profile.id)?.extensions.addTab(contents, window)
  window.on('closed', () => tabs.delete(contents))
  contents.on('did-create-window', (popup) => track(popup, conversation, profile, contents))
}

/** A hidden window on the user's browser session, so its pages keep the user's sign-ins. */
function openTab(
  url: string,
  conversation: string,
  team: string,
  profile: BrowserProfileRuntime,
): WebContents {
  const window = new BrowserWindow({
    ...VIEWPORT,
    useContentSize: true,
    enableLargerThanScreen: true,
    resizable: false,
    show: false,
    opacity: 0,
    webPreferences: {
      session: profile.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const contents = window.webContents

  track(window, conversation, profile)
  // Closing a shown tab hides it again, as the conversation still drives it.
  // A quit closes it for real, or the app never exits and an update never installs.
  window.on('close', (event) => {
    if (isAppQuitting()) return
    event.preventDefault()
    if (window.isVisible()) handBack(team, conversation, contents.id)
    window.hide()
  })
  contents.loadURL(url).catch(() => {
    // A failed load leaves the tab on its error page, which `describe` reports.
  })

  return contents
}

/** Puts a tab on screen, with the sign-in popups its page opened, and theirs, above it. */
function show(contents: WebContents): void {
  raiseWindow(tabs.get(contents)?.window)
  for (const [popup, tab] of tabs) if (tab.opener === contents) show(popup)
}

/** Ends every agent tab, for when the app's last window closes where that quits it. */
export function closeBrowserTabs(): void {
  for (const { window } of tabs.values()) window.destroy()
}

function describe(contents: WebContents) {
  const profile = tabs.get(contents)?.profile

  return {
    tab: contents.id,
    url: contents.getURL(),
    title: contents.getTitle(),
    loading: contents.isLoading(),
    profile: profile
      ? { id: profile.profile.id, name: profile.profile.name }
      : { id: defaultBrowserProfileId(), name: defaultBrowserProfileId() },
  }
}

/** Runs one `local_browser` action against the workspace's browser tabs. */
export async function runBrowserCall(call: BrowserCall): Promise<CuaToolResult> {
  // Without a conversation, tabs nobody opened (the app's own renderer included) would match.
  if (!call.session) return failed('session is required.')
  if (call.profileId !== undefined) {
    if (!isBrowserProfileId(call.profileId)) return failed('Browser profile is unavailable.')
    try {
      browserRuntime(call.profileId)
    } catch {
      return failed('Browser profile is unavailable.')
    }
  }
  const conversationTabs = browserTabs(call.session)

  if (call.action === 'tabs') {
    const visible = conversationTabs.filter(
      (contents) =>
        call.profileId === undefined || tabs.get(contents)?.profile.profile.id === call.profileId,
    )

    return withDownloadNews(call.session, text(visible.map(describe)))
  }
  if (call.action === 'dock') return dockMirrorOf(call)
  if (call.action === 'focus') return focusDockTab(call)
  // The iPhone closes a dock tab by its workspace id; an agent closes its own tab.
  if (call.action === 'close' && call.dockTab !== undefined) return closeDockTab(call)
  if (call.action === 'dock_open') return openDockTab(call)
  if (call.action === 'fetch') return proxyFetch(call)
  if (call.action === 'open') {
    if (!isHttp(call.url)) return failed('url must be an http(s) URL.')
    const profile = browserRuntime(call.profileId ?? defaultBrowserProfileId())
    const contents = openTab(call.url, call.session, call.team, profile)

    await loaded(contents)

    return text(describe(contents))
  }
  const contents = conversationTabs.find((c) => c.id === call.tab)

  if (!contents)
    return failed(
      `Tab ${String(call.tab)} is not one this conversation opened; list its tabs with action "tabs".`,
    )
  if (call.profileId !== undefined && tabs.get(contents)?.profile.profile.id !== call.profileId)
    return failed('Browser profile is unavailable.')
  if (call.action === 'navigate') {
    const { url } = call

    if (!isHttp(url)) return failed('url must be an http(s) URL.')
    // A failed load still leaves the tab on its error page, which `describe` reports.
    await unthrottled(contents, () =>
      onPage(contents, contents.loadURL(url), { ms: LOAD_TIMEOUT_MS }),
    ).catch(() => {})

    return text(describe(contents))
  }
  if (call.action === 'eval') {
    if (!call.script) return failed('script is required.')
    // A user gesture lets the script click through what only a real click may open.
    const { script } = call
    const value: unknown = await unthrottled(contents, async () => {
      const result: unknown = await onPage(contents, contents.executeJavaScript(script, true), {
        untilNavigation: true,
      })

      await loaded(contents)

      return result
    })

    return withDownloadNews(call.session, text(value === undefined ? 'undefined' : value))
  }
  if (call.action === 'show') {
    show(contents)

    return text(`Tab ${String(contents.id)} is on this computer's screen; closing it wakes you.`)
  }
  if (call.action === 'close') {
    tabs.get(contents)?.window.destroy()

    return text(`Closed tab ${String(contents.id)}.`)
  }
  if (call.action === 'record_start') {
    // A recorded page keeps running at full speed until record_stop.
    contents.setBackgroundThrottling(false)
    await startRecording(contents, call.video ? openVideoWindow : undefined)

    return text(`Recording tab ${String(contents.id)}. Use the page, then call record_stop.`)
  }
  if (call.action === 'record_stop') {
    contents.setBackgroundThrottling(true)
    const profile = tabs.get(contents)?.profile

    if (!profile) return failed('The tab closed before its recording could be saved.')

    return text(
      await stopRecording(contents, {
        dir: path.join(profile.profileRoot, 'har'),
        creator: { name: 'Cerin Desktop', version: app.getVersion() },
      }),
    )
  }
  const image = await unthrottled(contents, () => onPage(contents, contents.capturePage()))

  if (image.isEmpty())
    return failed('The tab painted nothing to capture. eval still reads its page.')

  return {
    content: [
      { type: 'image', mimeType: 'image/jpeg', data: image.toJPEG(80).toString('base64') },
      { type: 'text', text: JSON.stringify(describe(contents)) },
    ],
  }
}
