// The browser toolbar's view of one profile's extensions, and its actions.
import path from 'node:path'

import { nativeImage, webContents } from 'electron'

import { appWindowOwner } from '../app-window-owner.ts'
import {
  browserRuntime,
  browserRuntimeForSession,
  defaultBrowserProfileId,
} from '../browser-profiles/runtime.ts'

import { extensionHost } from './host.ts'
import { logError } from './log.ts'
import { extensionState, install, remove, setPinned } from './manage.ts'
import { isExtensionId } from './store.ts'

import type { BrowserExtensionItem } from '../../../src/api/browser-extension-types.ts'
import type { BrowserProfileRuntime } from '../browser-profiles/runtime.ts'
import type { IpcMainInvokeEvent } from 'electron'

type Icons = Record<string, string | undefined>

function iconOf(extension: Electron.Extension): string | null {
  const manifest = extension.manifest as {
    icons?: Icons
    action?: { default_icon?: string | Icons }
    browser_action?: { default_icon?: string | Icons }
  }
  const declared = manifest.action?.default_icon ?? manifest.browser_action?.default_icon
  const icons: Icons =
    typeof declared === 'string' ? { '32': declared } : { ...manifest.icons, ...declared }
  const sizes = Object.keys(icons)
    .map(Number)
    .filter((size) => size > 0)
    .sort((a, b) => a - b)
  const size = sizes.findLast((n) => n <= 64) ?? sizes.at(0)
  const file = size === undefined ? undefined : icons[String(size)]

  if (!file) return null
  const resolved = path.resolve(extension.path, file.replace(/^\//, ''))

  if (!resolved.startsWith(extension.path + path.sep)) return null
  const image = nativeImage.createFromPath(resolved)

  return image.isEmpty() ? null : image.toDataURL()
}

function list(runtime: BrowserProfileRuntime, tabId: number): BrowserExtensionItem[] {
  const state = extensionHost(runtime.profile.id)?.action.getState() ?? { actions: [] }
  const profile = extensionState(runtime.profile.id)
  const loaded = runtime.session.extensions
    .getAllExtensions()
    .map((extension): BrowserExtensionItem => {
      const action = state.actions.find((candidate) => candidate.id === extension.id)
      const forTab = action?.tabs[String(tabId)]
      const text = forTab?.text ?? action?.text ?? ''

      return {
        id: extension.id,
        name: extension.name,
        icon: iconOf(extension),
        pinned: profile.pinned.has(extension.id),
        badge: text ? { text, color: forTab?.color ?? action?.color ?? null } : null,
        error: null,
      }
    })
  const turnedOff = [...profile.failed].map(([id, { name, error }]): BrowserExtensionItem => ({
    id,
    name,
    icon: null,
    pinned: false,
    badge: null,
    error,
  }))

  return [...loaded, ...turnedOff].sort((a, b) => a.name.localeCompare(b.name))
}

function dockTab(id: unknown) {
  const tab = typeof id === 'number' ? webContents.fromId(id) : undefined

  if (!tab || tab.isDestroyed()) return null
  const runtime = browserRuntimeForSession(tab.session)

  return runtime ? { tab, runtime } : null
}

function requestedRuntime(profileId: unknown): BrowserProfileRuntime {
  if (profileId === undefined) return browserRuntime(defaultBrowserProfileId())
  if (typeof profileId !== 'string') throw new TypeError('Expected a browser profile id')

  return browserRuntime(profileId)
}

const finite = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0)

function extensionId(id: unknown) {
  if (!isExtensionId(id)) throw new TypeError('Not an extension ID')

  return id
}

export const browserExtensionChannels = {
  'browser-extensions:list': (event: IpcMainInvokeEvent, tabId: unknown) => {
    appWindowOwner(event)
    const found = dockTab(tabId)

    return found ? list(found.runtime, found.tab.id) : null
  },
  'browser-extensions:add': (event: IpcMainInvokeEvent, id: unknown, profileId?: unknown) => {
    appWindowOwner(event)
    const runtime = requestedRuntime(profileId)

    if (!extensionHost(runtime.profile.id)) throw new Error('Browser extensions are unavailable')

    return install(runtime, extensionId(id))
  },
  'browser-extensions:remove': (event: IpcMainInvokeEvent, id: unknown, profileId?: unknown) => {
    appWindowOwner(event)

    return remove(requestedRuntime(profileId), extensionId(id))
  },
  'browser-extensions:pin': (
    event: IpcMainInvokeEvent,
    id: unknown,
    pin: unknown,
    profileId?: unknown,
  ) => {
    appWindowOwner(event)

    return setPinned(requestedRuntime(profileId), extensionId(id), pin === true)
  },
  'browser-extensions:activate': (
    event: IpcMainInvokeEvent,
    id: unknown,
    tabId: unknown,
    anchor: unknown,
  ) => {
    appWindowOwner(event)
    const found = dockTab(tabId)
    const host = found ? extensionHost(found.runtime.profile.id) : null
    const { x, y, width, height } = (anchor ?? {}) as Record<string, unknown>

    if (!found || !host) {
      logError(
        `${String(id)} not opened:`,
        host ? 'the tab is not a Dock tab' : 'no extension host',
      )

      return
    }
    host.extensions.selectTab(found.tab)
    try {
      host.action.activateClick({
        extensionId: extensionId(id),
        tabId: found.tab.id,
        anchorRect: { x: finite(x), y: finite(y), width: finite(width), height: finite(height) },
      })
    } catch (error) {
      logError(`${String(id)} not opened:`, error)
      throw error
    }
  },
  'browser-extensions:select-tab': (event: IpcMainInvokeEvent, tabId: unknown) => {
    appWindowOwner(event)
    const found = dockTab(tabId)

    if (found) extensionHost(found.runtime.profile.id)?.extensions.selectTab(found.tab)
  },
}
