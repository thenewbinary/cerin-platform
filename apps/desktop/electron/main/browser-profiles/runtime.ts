import path from 'node:path'

import { app, session, webContents } from 'electron'

import { DEFAULT_BROWSER_PROFILE_ID, profilePartition } from './store.ts'

import type { BrowserProfileCatalog, BrowserProfileRecord } from './store.ts'
import type { Session } from 'electron'

export type BrowserProfileRuntime = {
  profile: BrowserProfileRecord
  session: Session
  profileRoot: string
  extensionRoot: string
  importRoot: string
  downloadDir: string
}

let currentCatalog: BrowserProfileCatalog | null = null
let runtimes = new Map<string, BrowserProfileRuntime>()
const activities = new Map<string, number>()

export class BrowserRuntimeError extends Error {
  readonly code: 'profile-not-found' | 'profile-unavailable' | 'profile-in-use' | 'invalid-input'

  constructor(code: BrowserRuntimeError['code']) {
    super(code)
    this.code = code
  }
}

export function profilePaths(record: BrowserProfileRecord): Omit<BrowserProfileRuntime, 'session'> {
  const userData = app.getPath('userData')
  const downloads = app.getPath('downloads')
  const profileRoot =
    record.id === DEFAULT_BROWSER_PROFILE_ID
      ? path.join(userData, 'browser-profiles', 'default')
      : path.join(userData, 'browser-profiles', record.id)

  return {
    profile: record,
    profileRoot,
    extensionRoot:
      record.id === DEFAULT_BROWSER_PROFILE_ID
        ? path.join(userData, 'browser-extensions')
        : path.join(profileRoot, 'browser-extensions'),
    importRoot: path.join(profileRoot, 'imports'),
    downloadDir:
      record.id === DEFAULT_BROWSER_PROFILE_ID
        ? downloads
        : path.join(downloads, 'Cerin Profiles', record.id),
  }
}

export function createBrowserRuntime(record: BrowserProfileRecord): BrowserProfileRuntime {
  const browser = session.fromPartition(profilePartition(record.id))

  if (!browser.isPersistent()) throw new BrowserRuntimeError('profile-unavailable')

  return { ...profilePaths(record), session: browser }
}

export function installBrowserRuntime(runtime: BrowserProfileRuntime): void {
  runtimes.set(runtime.profile.id, runtime)
}

export function setBrowserProfileCatalog(catalog: BrowserProfileCatalog): void {
  currentCatalog = catalog
}

export function browserProfileCatalog(): BrowserProfileCatalog {
  if (!currentCatalog) throw new BrowserRuntimeError('profile-unavailable')

  return currentCatalog
}

export function browserProfileRuntimes(): BrowserProfileRuntime[] {
  return [...runtimes.values()]
}

export function browserRuntime(id: string): BrowserProfileRuntime {
  const runtime = runtimes.get(id)

  if (!runtime) throw new BrowserRuntimeError('profile-not-found')
  if (runtime.profile.state !== 'active') throw new BrowserRuntimeError('profile-unavailable')

  return runtime
}

export function optionalBrowserRuntime(id: string): BrowserProfileRuntime | null {
  return runtimes.get(id) ?? null
}

export function defaultBrowserProfileId(): string {
  return currentCatalog?.defaultProfileId ?? DEFAULT_BROWSER_PROFILE_ID
}

export function browserRuntimeForSession(value: Session): BrowserProfileRuntime | null {
  for (const runtime of runtimes.values()) if (runtime.session === value) return runtime

  return null
}

export function browserPartitionProfile(partition: string): BrowserProfileRuntime | null {
  for (const runtime of runtimes.values())
    if (profilePartition(runtime.profile.id) === partition) return runtime

  return null
}

export function acquireBrowserProfileActivity(id: string): () => void {
  browserRuntime(id)
  activities.set(id, (activities.get(id) ?? 0) + 1)
  let released = false

  return () => {
    if (released) return
    released = true
    const count = activities.get(id) ?? 0

    if (count <= 1) activities.delete(id)
    else activities.set(id, count - 1)
  }
}

export function browserProfileInUse(id: string): boolean {
  const runtime = optionalBrowserRuntime(id)

  if ((activities.get(id) ?? 0) > 0) return true
  if (!runtime) return false

  return webContents
    .getAllWebContents()
    .some((contents) => !contents.isDestroyed() && contents.session === runtime.session)
}

export function removeBrowserProfileRuntime(id: string): void {
  runtimes.delete(id)
  activities.delete(id)
}

export function clearBrowserProfileRuntimeForTests(): void {
  currentCatalog = null
  runtimes = new Map()
  activities.clear()
}
