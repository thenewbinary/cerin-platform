// The conversation's Dock as the iPhone mirrors and changes it.
import { BrowserWindow } from 'electron'

import { raiseWindow } from '../../window-raise.ts'
import {
  browserRuntime,
  browserRuntimeForSession,
  defaultBrowserProfileId,
} from '../browser-profiles/runtime.ts'

import { failed } from './cua-host.ts'

import type { BrowserCall } from './browser-stream.ts'
import type { CuaToolResult } from './cua-host.ts'
import type { BrowserProfileRuntime } from '../browser-profiles/runtime.ts'

const text = (value: unknown): CuaToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }],
})

/** The renderer contract that carries explicit profile ownership. */
export const DOCK_PROFILE_CONTRACT = 'profile-v1'

/** How long a window's renderer may take to answer; one with no workspace yet never does. */
const ANSWER_TIMEOUT_MS = 5_000

export type DockTabEntry = {
  id: string
  kind: string
  title: string
  href: string
  url?: string
  /** Required for a browser tab on a profile-v1 mirror; absent on legacy mirrors. */
  profileId?: string
}
export type DockMirror = {
  /** New renderers declare this. A missing marker is a legitimate pre-profile renderer. */
  contract?: typeof DOCK_PROFILE_CONTRACT
  tabs: DockTabEntry[]
  activeTabId: string | null
  recent: { href: string; title: string; url?: string }[]
}

/** Calls a renderer helper, or returns null if it is missing or too slow. */
async function ask<T>(window: BrowserWindow, fn: string, ...args: unknown[]): Promise<T | null> {
  const call = `window.${fn}?.(${args.map((arg) => JSON.stringify(arg)).join(', ')}) ?? null`
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ANSWER_TIMEOUT_MS)
  })

  try {
    const answer = (window.webContents.executeJavaScript(call) as Promise<T | null>).catch(
      () => null,
    )

    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

// An agent's tab and an extension's page are windows on the browser session; only the app's own answer.
const windows = () =>
  BrowserWindow.getAllWindows().filter(
    (window) => !window.isDestroyed() && !browserRuntimeForSession(window.webContents.session),
  )

/** Legacy omission is Default; profile-v1 must name a valid profile on every browser tab. */
export function normalizeDockMirror(value: unknown): DockMirror | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const mirror = value as DockMirror

  if (!Array.isArray(mirror.tabs)) return null
  if (mirror.contract !== undefined && mirror.contract !== DOCK_PROFILE_CONTRACT) return null
  const modern = mirror.contract === DOCK_PROFILE_CONTRACT
  const tabs: DockTabEntry[] = []

  for (const tab of mirror.tabs) {
    if (!tab || typeof tab !== 'object') return null
    if (
      typeof tab.id !== 'string' ||
      typeof tab.kind !== 'string' ||
      typeof tab.title !== 'string' ||
      typeof tab.href !== 'string'
    )
      return null
    if (tab.kind !== 'team.browser') {
      tabs.push({ ...tab, profileId: undefined })
      continue
    }

    const profileId = modern ? tab.profileId : defaultBrowserProfileId()

    if (typeof profileId !== 'string' || profileId.length === 0) return null
    let runtime: BrowserProfileRuntime

    try {
      runtime = browserRuntime(profileId)
    } catch {
      return null
    }
    tabs.push({ ...tab, profileId: runtime.profile.id })
  }

  return {
    ...(modern ? { contract: DOCK_PROFILE_CONTRACT } : {}),
    tabs,
    activeTabId: typeof mirror.activeTabId === 'string' ? mirror.activeTabId : null,
    recent: Array.isArray(mirror.recent) ? mirror.recent : [],
  }
}

/** Each window's view of the conversation's dock, with the window it came from. */
async function mirrors(call: BrowserCall) {
  const found: { window: BrowserWindow; mirror: DockMirror }[] = []

  for (const window of windows()) {
    const raw = await ask<unknown>(window, 'cerinDockMirror', call.session, call.team)
    const mirror = normalizeDockMirror(raw)

    if (mirror) found.push({ window, mirror })
  }

  return found
}

function requestedProfile(call: BrowserCall) {
  return browserRuntime(call.profileId ?? defaultBrowserProfileId()).profile.id
}

/** The dock across this Mac's windows: its tabs once each, the front tab and Recent from the first. */
export async function dockMirrorOf(call: BrowserCall): Promise<CuaToolResult> {
  let profileId: string | null

  try {
    profileId = call.profileId === undefined ? null : requestedProfile(call)
  } catch {
    return failed('Browser profile is unavailable.')
  }
  const found = await mirrors(call)
  const tabs = new Map<string, DockTabEntry>()

  for (const { mirror } of found) {
    for (const tab of mirror.tabs) {
      if (tabs.has(tab.id)) continue
      if (tab.kind === 'team.browser' && profileId && tab.profileId !== profileId) continue
      tabs.set(tab.id, tab)
    }
  }
  const visible = [...tabs.values()]
  const first = found.find(({ mirror }) =>
    mirror.activeTabId ? visible.some((tab) => tab.id === mirror.activeTabId) : false,
  )

  return text({
    ...(found.some(({ mirror }) => mirror.contract === DOCK_PROFILE_CONTRACT)
      ? { contract: DOCK_PROFILE_CONTRACT }
      : {}),
    tabs: visible,
    activeTabId: first?.mirror.activeTabId ?? null,
    recent: found[0]?.mirror.recent ?? [],
  })
}

/** Browser pages the proxy may reach in exactly one selected profile. */
export async function dockBrowserTargets(
  call: BrowserCall,
  profileId?: string,
): Promise<{ id: string; url: string; profileId: string }[]> {
  const targets = (await mirrors(call)).flatMap(({ mirror }) =>
    mirror.tabs.flatMap((tab) =>
      tab.kind === 'team.browser' && tab.url && tab.profileId
        ? [{ id: tab.id, url: tab.url, profileId: tab.profileId }]
        : [],
    ),
  )

  return profileId === undefined
    ? targets
    : targets.filter((target) => target.profileId === profileId)
}

/** The window and exact tab entry holding one of the conversation's Dock tabs. */
async function tabWith(call: BrowserCall) {
  if (!call.dockTab) return null
  let requested: string | null

  try {
    requested = call.profileId === undefined ? null : requestedProfile(call)
  } catch {
    return null
  }
  for (const { window, mirror } of await mirrors(call)) {
    const tab = mirror.tabs.find((entry) => entry.id === call.dockTab)

    if (!tab) continue
    if (requested && (tab.kind !== 'team.browser' || tab.profileId !== requested)) return null

    return { window, tab }
  }

  return null
}

const notInDock = (call: BrowserCall) =>
  failed(`Tab ${String(call.dockTab)} is not in this conversation's dock.`)

/** Shows a dock tab on this Mac: its window, its chat, its tab. */
export async function focusDockTab(call: BrowserCall): Promise<CuaToolResult> {
  const found = await tabWith(call)
  const window = found?.window

  if (!window) return notInDock(call)
  if (!raiseWindow(window)) return failed('No Cerin window is showing this tab.')
  window.webContents.send('agent:focus-session', {
    sessionId: call.session,
    teamId: call.team,
    dockTab: call.dockTab,
  })

  return text({
    id: call.dockTab,
    ...(found.tab.kind === 'team.browser' ? { profileId: found.tab.profileId } : {}),
  })
}

/** Closes a dock tab from the phone, as its × does on the Mac. */
export async function closeDockTab(call: BrowserCall): Promise<CuaToolResult> {
  const found = await tabWith(call)

  if (!found) return notInDock(call)
  const closed = await ask<boolean>(found.window, 'cerinCloseDockTab', call.session, call.dockTab)

  return closed ? text({ closed: call.dockTab }) : notInDock(call)
}

function browserTarget(target: { href: string } | { page: string }) {
  try {
    return 'page' in target
      ? target.page === 'team.browser'
      : /^\/teams\/[^/]+\/browser\/?$/u.test(new URL(target.href, 'https://cerin.invalid').pathname)
  } catch {
    return false
  }
}

/** Opens a Dock page; omitted browser identity is legacy Default, explicit identity must resolve. */
export async function openDockTab(call: BrowserCall): Promise<CuaToolResult> {
  const target = call.href ? { href: call.href } : call.page ? { page: call.page } : null

  if (!target) return failed('href or page is required.')
  let profileId: string | undefined
  const browser = browserTarget(target)

  if (call.profileId !== undefined || browser) {
    try {
      profileId = requestedProfile(call)
    } catch {
      return failed('Browser profile is unavailable.')
    }
  }
  if (profileId && profileId !== defaultBrowserProfileId()) {
    const compatible = (await mirrors(call)).some(
      ({ mirror }) => mirror.contract === DOCK_PROFILE_CONTRACT,
    )

    if (!compatible)
      return failed('This Cerin Desktop does not carry browser profile ownership yet.')
  }
  const wanted = profileId && browser ? { ...target, profileId } : target

  for (const window of windows()) {
    const id = await ask<string>(window, 'cerinOpenDockTab', call.session, call.team, wanted)

    if (id) {
      if (profileId && browser) {
        const owned = (await mirrors(call)).some(({ mirror }) =>
          mirror.tabs.some((tab) => tab.id === id && tab.profileId === profileId),
        )

        if (!owned) {
          await ask<boolean>(window, 'cerinCloseDockTab', call.session, id).catch(() => false)

          return failed('The browser tab did not retain its requested profile.')
        }
      }

      return text({ id, ...(profileId && browser ? { profileId } : {}) })
    }
  }

  return failed(
    'No Cerin window could open it. Cerin Desktop needs a window signed in to this team.',
  )
}
