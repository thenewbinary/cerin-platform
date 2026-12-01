import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { app, BrowserWindow } from 'electron'

import { guardBrowserDownloads } from './browser-downloads.ts'
import {
  acquireBrowserProfileActivity,
  browserPartitionProfile,
  browserRuntimeForSession,
} from './browser-profiles/runtime.ts'
import { CHANGELOG_PAGE_PREFIX } from './changelog-feed.ts'
import { saveAgentDownload } from './local-runtime/agent-downloads.ts'
import { openExternal } from './open-external.ts'

import type { BrowserProfileRuntime } from './browser-profiles/runtime.ts'

function isHttp(url: string) {
  return /^https?:\/\//i.test(url)
}

/** Sign-in pages that report back to their opener even when opened without window features. */
const SIGN_IN_HOSTS = new Set([
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
])

/**
 * A popup the page needs as a real window: one asked for with window features
 * (Google, Apple and Microsoft sign-in all do), or a known sign-in page. It
 * keeps `window.opener`, which a page loaded in place has lost.
 */
function isPopup(url: string, disposition: string) {
  if (disposition === 'new-window') return true
  const { hostname, pathname } = new URL(url)

  return SIGN_IN_HOSTS.has(hostname) || (hostname === 'github.com' && pathname.startsWith('/login'))
}

/**
 * A popup sits above the window that opened it. A hidden agent tab's popup stays
 * hidden instead, as a tab of its own (browser-tabs.ts), until it or its tab is shown;
 * transparent until its first paint, like that tab.
 */
function popupPlacement(opener: BrowserWindow | null) {
  return opener?.isVisible() === false
    ? { show: false, opacity: 0 }
    : { parent: opener ?? undefined }
}

function openExternally(url: string) {
  openExternal(url).catch((e: unknown) => {
    console.error('[open-external]', url, e)
  })
}

/** What `navigator.clipboard.writeText` asks for; Chrome grants it without a prompt. */
const CLIPBOARD_WRITE = 'clipboard-sanitized-write'

const isExtensionPage = (url: string) => url.startsWith('chrome-extension://')

function configureBrowserSession(profile: BrowserProfileRuntime) {
  const browserSession = profile.session

  browserSession.setDownloadPath(profile.downloadDir)
  browserSession.setPermissionCheckHandler(
    (_contents, permission) => permission === CLIPBOARD_WRITE,
  )
  browserSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(permission === CLIPBOARD_WRITE),
  )
  browserSession.setDevicePermissionHandler(() => false)
  browserSession.setUserAgent(
    browserSession
      .getUserAgent()
      .replace(/ ([^\s/()]+)\/\S+/g, (token, product: string) =>
        ['AppleWebKit', 'Chrome', 'Safari'].includes(product) ? token : '',
      ),
  )
  browserSession.registerPreloadScript({
    id: 'cerin-browser-chrome-object',
    type: 'frame',
    filePath: path.join(path.dirname(fileURLToPath(import.meta.url)), 'browser-preload.cjs'),
    matches: ['http://*/*', 'https://*/*'],
  })
}

/** Installs the one global WebContents guard after each profile's session has been configured. */
export function initWebviewGuard() {
  if (app.listenerCount('web-contents-created', guardWebContents) === 0)
    app.on('web-contents-created', guardWebContents)
}

const tracks = new Map<BrowserProfileRuntime['session'], ReturnType<typeof guardBrowserDownloads>>()

export function registerWebviewGuardProfile(profile: BrowserProfileRuntime) {
  configureBrowserSession(profile)
  tracks.set(
    profile.session,
    guardBrowserDownloads(profile.session, saveAgentDownload, {
      acquire: () => acquireBrowserProfileActivity(profile.profile.id),
    }),
  )
}

export function unregisterWebviewGuardProfile(profile: BrowserProfileRuntime) {
  tracks.delete(profile.session)
}

function guardWebContents(_event: Electron.Event, contents: Electron.WebContents) {
  contents.on('will-attach-webview', (event, webPreferences, params) => {
    const profile = params.partition ? browserPartitionProfile(params.partition) : null
    const allowed = profile ? isHttp(params.src) : params.src.startsWith(CHANGELOG_PAGE_PREFIX)

    if (!allowed) {
      event.preventDefault()

      return
    }
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.nodeIntegrationInSubFrames = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    webPreferences.webSecurity = true
  })

  // Session identity remains stable during redirects and failed navigation.
  const browser = browserRuntimeForSession(contents.session)

  if (browser) tracks.get(browser.session)?.(contents)
  // Extension popups and pages are windows of their own in the user's session; Dock tabs never
  // show extension pages.
  const extensionHost = browser !== null && contents.getType() !== 'webview'

  // Browser popups are windows in the browser session and get the same guard.
  if (contents.getType() !== 'webview' && !browser) return
  const guardNavigation = (event: Electron.Event, url: string) => {
    if (extensionHost && isExtensionPage(url)) return
    if (browser ? isHttp(url) : url.startsWith(CHANGELOG_PAGE_PREFIX)) return
    event.preventDefault()
    if (!browser) openExternally(url)
  }

  contents.setWindowOpenHandler(({ url, disposition }) => {
    // A link in an extension's page opens in a new window, as in Chrome, not over the page.
    if (
      (browser && isHttp(url) && isPopup(url, disposition)) ||
      (extensionHost && isExtensionPage(contents.getURL()) && (isHttp(url) || isExtensionPage(url)))
    )
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...popupPlacement(BrowserWindow.fromWebContents(contents.hostWebContents ?? contents)),
          autoHideMenuBar: true,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
        },
      }
    if (browser && isHttp(url))
      void contents.loadURL(url).catch(() => {
        // The guest's did-fail-load event displays navigation failures.
      })
    else if (!browser) openExternally(url)

    return { action: 'deny' }
  })
  // A popup outliving its tab has no page left to sign in.
  contents.on('did-create-window', (popup) => {
    contents.once('destroyed', () => {
      if (!popup.isDestroyed()) popup.close()
    })
  })
  contents.on('will-navigate', guardNavigation)
  contents.on('will-redirect', guardNavigation)
}
