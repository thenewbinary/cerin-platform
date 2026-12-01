// Chrome extension APIs in each persistent Dock browser profile session.
import { app, BrowserWindow, webContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'

import { logError, uncaughtException } from './log.ts'
import {
  clearBrowserExtensionState,
  checkForUpdates,
  confirm,
  loadInstalled,
  notifyChanged,
} from './manage.ts'
import { builtInHosts, manifestDirs, nativeMessaging } from './native-messaging.ts'
import { addedAccess } from './warnings.ts'

import type { ExtensionManifest } from './warnings.ts'
import type { BrowserProfileRuntime } from '../browser-profiles/runtime.ts'

/** Updates wait a while after launch, so an update never races extensions starting up. */
const FIRST_UPDATE_CHECK_MS = 5 * 60_000
const UPDATE_CHECK_MS = 5 * 60 * 60_000

const GATED: Record<string, string | undefined> = {
  cookies: 'cookies',
  webNavigation: 'webNavigation',
  notifications: 'notifications',
  contextMenus: 'contextMenus',
}

type Router = {
  handlers: Map<string, { permission?: string }>
  handle: (name: string, callback: unknown, options: { permission: string }) => void
  addListener: (listener: unknown, extensionId: string, eventName: string) => unknown
}
export type BrowserActionApi = {
  getState: () => {
    actions: {
      id: string
      text?: string
      color?: string
      tabs: Record<string, { text?: string; color?: string } | undefined>
    }[]
  }
  activateClick: (details: {
    extensionId: string
    tabId: number
    anchorRect: { x: number; y: number; width: number; height: number }
  }) => void
  observers: Set<unknown>
}

type ProfileHost = {
  runtime: BrowserProfileRuntime
  extensions: ElectronChromeExtensions
  action: BrowserActionApi
  native: ReturnType<typeof nativeMessaging>
  windows: Set<BrowserWindow>
  webContentsCreated: (_event: Electron.Event, contents: Electron.WebContents) => void
  updateTimer?: ReturnType<typeof setTimeout>
  interval?: ReturnType<typeof setInterval>
}

const hosts = new Map<string, ProfileHost>()

export const extensionHost = (profileId: string) => hosts.get(profileId) ?? null

function internals(extensions: ElectronChromeExtensions) {
  const inner = extensions as unknown as {
    ctx?: { router?: Router }
    api?: { browserAction?: BrowserActionApi }
  }
  const router = inner.ctx?.router
  const action = inner.api?.browserAction

  if (
    !(router?.handlers instanceof Map) ||
    typeof router.handle !== 'function' ||
    typeof router.addListener !== 'function' ||
    typeof action?.getState !== 'function' ||
    typeof action.activateClick !== 'function' ||
    !(action.observers instanceof Set)
  )
    throw new Error('electron-chrome-extensions changed its internals; check host.ts')

  return { router, action }
}

function hasPermission(runtime: BrowserProfileRuntime, extensionId: string, name: string) {
  const permission = GATED[name.split('.')[0]]
  const manifest = runtime.session.extensions.getExtension(extensionId)?.manifest as
    ExtensionManifest | undefined

  return !permission || (manifest?.permissions ?? []).includes(permission)
}

function gateApis(runtime: BrowserProfileRuntime, router: Router) {
  for (const [name, handler] of router.handlers) {
    const permission = GATED[name.split('.')[0]]

    if (permission) handler.permission = permission
    if (/^runtime\.\w*Native/.test(name)) router.handlers.delete(name)
  }
  const addListener = router.addListener.bind(router)

  router.addListener = (listener, extensionId, eventName) =>
    hasPermission(runtime, extensionId, eventName)
      ? addListener(listener, extensionId, eventName)
      : undefined
}

function openExtensionWindow(
  host: ProfileHost,
  url: string | undefined,
  bounds: { width?: number; height?: number; left?: number; top?: number } = {},
) {
  const window = new BrowserWindow({
    width: bounds.width ?? 1000,
    height: bounds.height ?? 760,
    x: bounds.left,
    y: bounds.top,
    autoHideMenuBar: true,
    webPreferences: {
      session: host.runtime.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  host.windows.add(window)
  host.extensions.addTab(window.webContents, window)
  window.once('closed', () => host.windows.delete(window))
  window.loadURL(url ?? 'about:blank').catch(() => {
    // The window shows its own load error.
  })

  return window
}

function closeExtensionWindow(host: ProfileHost, window: unknown) {
  if (window instanceof BrowserWindow && host.windows.has(window) && !window.isDestroyed())
    window.close()
}

/** Starts one extension host on one profile session and loads that profile's extensions. */
export async function initBrowserExtensions(runtime: BrowserProfileRuntime): Promise<void> {
  const host = {} as ProfileHost
  const extensions = new ElectronChromeExtensions({
    session: runtime.session,
    createTab: (details: { url?: string }) => {
      const window = openExtensionWindow(host, details.url)

      return Promise.resolve([window.webContents, window])
    },
    removeTab: (_tab, window) => closeExtensionWindow(host, window),
    createWindow: (details: {
      url?: string | string[]
      width?: number
      height?: number
      left?: number
      top?: number
    }) =>
      Promise.resolve(
        openExtensionWindow(
          host,
          Array.isArray(details.url) ? details.url[0] : details.url,
          details,
        ),
      ),
    removeWindow: (window) => closeExtensionWindow(host, window),
    requestPermissions: (extension, permissions: { permissions?: string[]; origins?: string[] }) =>
      confirm(
        'Extension permissions',
        `"${extension.name}" wants more access`,
        addedAccess(
          {},
          { permissions: permissions.permissions, host_permissions: permissions.origins },
        ),
        'Allow',
      ),
  })
  const { router, action } = internals(extensions)
  const native = nativeMessaging(manifestDirs(), builtInHosts())
  const onContentsCreated = (_event: Electron.Event, contents: Electron.WebContents) => {
    contents.on('did-attach-webview', (_attach, guest) => {
      const window = BrowserWindow.fromWebContents(contents)

      if (window && guest.session === runtime.session) extensions.addTab(guest, window)
    })
  }

  Object.assign(host, {
    runtime,
    extensions,
    action,
    native,
    windows: new Set(),
    webContentsCreated: onContentsCreated,
  })
  hosts.set(runtime.profile.id, host)
  gateApis(runtime, router)
  router.handle('runtime.connectNative', native.connectNative, { permission: 'nativeMessaging' })
  router.handle('runtime.disconnectNative', native.disconnectNative, {
    permission: 'nativeMessaging',
  })
  router.handle('runtime.sendNativeMessage', native.sendNativeMessage, {
    permission: 'nativeMessaging',
  })
  runtime.session.extensions.on('extension-unloaded', (_event, extension) =>
    native.closeAll(extension.id),
  )
  runtime.session.serviceWorkers.on(
    'console-message',
    (_event, { message, sourceUrl, lineNumber }) => {
      const uncaught = uncaughtException(message, sourceUrl, lineNumber)

      if (uncaught) logError(uncaught)
    },
  )
  action.observers.add({
    isDestroyed: () => false,
    send: () => notifyChanged(runtime.profile.id),
  })
  app.on('web-contents-created', onContentsCreated)
  for (const contents of webContents.getAllWebContents()) {
    const embedder = contents.hostWebContents
    const window = embedder ? BrowserWindow.fromWebContents(embedder) : null

    if (window && contents.session === runtime.session) extensions.addTab(contents, window)
  }

  await loadInstalled(runtime)
  host.updateTimer = setTimeout(() => {
    void checkForUpdates(runtime)
    host.interval = setInterval(() => void checkForUpdates(runtime), UPDATE_CHECK_MS)
  }, FIRST_UPDATE_CHECK_MS)
}

/** Stops every extension-owned resource for one profile before its storage is removed. */
export async function disposeBrowserExtensions(profileId: string): Promise<void> {
  const host = hosts.get(profileId)

  if (!host) return
  hosts.delete(profileId)
  clearTimeout(host.updateTimer)
  clearInterval(host.interval)
  app.off('web-contents-created', host.webContentsCreated)
  host.native.closeAll()
  for (const window of host.windows) if (!window.isDestroyed()) window.destroy()
  for (const extension of host.runtime.session.extensions.getAllExtensions())
    host.runtime.session.extensions.removeExtension(extension.id)
  clearBrowserExtensionState(profileId)
}

export async function disposeAllBrowserExtensions(): Promise<void> {
  await Promise.all([...hosts.keys()].map(disposeBrowserExtensions))
}
