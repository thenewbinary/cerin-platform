import fs from 'node:fs/promises'

import { app, ipcMain, session } from 'electron'

import { browserCookieChannels, initBrowserCookieImports } from './browser-cookies/channels.ts'
import { browserExtensionChannels } from './browser-extensions/channels.ts'
import { disposeBrowserExtensions, initBrowserExtensions } from './browser-extensions/host.ts'
import { logError } from './browser-extensions/log.ts'
import {
  browserProfileCatalog,
  browserProfileInUse,
  browserProfileRuntimes,
  createBrowserRuntime,
  defaultBrowserProfileId,
  installBrowserRuntime,
  optionalBrowserRuntime,
  profilePaths,
  removeBrowserProfileRuntime,
  setBrowserProfileCatalog,
} from './browser-profiles/runtime.ts'
import {
  profileFromRecord,
  browserProfileName,
  newBrowserProfile,
  readCatalog,
  writeCatalog,
} from './browser-profiles/store.ts'
import { grantsMicrophone } from './media-permission.ts'
import {
  initWebviewGuard,
  registerWebviewGuardProfile,
  unregisterWebviewGuardProfile,
} from './webview-guard.ts'

import type { browserRuntime } from './browser-profiles/runtime.ts'
import type { BrowserProfileRecord, BrowserProfileCatalog } from './browser-profiles/store.ts'
import type { BrowserErrorCode, BrowserProfile } from '../../src/api/browser-profiles.ts'

const MAX_BROWSER_PROFILES = 50

let initialized = false
let quitCookieFlush: Promise<void> | null = null

export class BrowserProfileServiceError extends Error {
  readonly code: BrowserErrorCode

  constructor(code: BrowserErrorCode) {
    super(code)
    this.code = code
  }
}

async function startProfile(record: BrowserProfileRecord) {
  const runtime = createBrowserRuntime(record)

  registerWebviewGuardProfile(runtime)
  installBrowserRuntime(runtime)
  initWebviewGuard()
  await initBrowserExtensions(runtime).catch((error: unknown) => {
    logError('failed to start:', error)
  })

  return runtime
}

/** Loads the profile catalog and starts every active persistent browser session before windows exist. */
export async function initBrowserSessions(): Promise<void> {
  const catalog = await readCatalog(app.getPath('userData'))
  const active = catalog.profiles.filter((profile) => profile.state === 'active')

  setBrowserProfileCatalog(catalog)

  for (const profile of active) await startProfile(profile)
  await initBrowserCookieImports()

  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    if (permission !== 'media') {
      callback(true)

      return
    }
    const { mediaTypes } = details as { mediaTypes?: string[] }

    callback(
      grantsMicrophone(
        details.requestingUrl,
        mediaTypes,
        process.env.VITE_DEV_SERVER_URL || 'app://./index.html',
      ),
    )
  })
  for (const [name, handler] of Object.entries(browserExtensionChannels))
    ipcMain.handle(name, handler as never)
  for (const [name, handler] of Object.entries(browserCookieChannels))
    ipcMain.handle(name, handler as never)
  initialized = true
}

function assertInitialized() {
  if (!initialized) throw new BrowserProfileServiceError('profile-unavailable')
}

export function listBrowserProfiles(): BrowserProfile[] {
  assertInitialized()
  const catalog = browserProfileCatalog()

  return catalog.profiles.map(profileFromRecord)
}

async function saveCatalog(catalog: BrowserProfileCatalog): Promise<void> {
  await writeCatalog(app.getPath('userData'), catalog)
  setBrowserProfileCatalog(catalog)
}

async function createBrowserProfileUnlocked(name: string): Promise<BrowserProfile> {
  assertInitialized()
  const catalog = browserProfileCatalog()

  if (
    catalog.profiles.filter((profile) => profile.state === 'active').length >= MAX_BROWSER_PROFILES
  )
    throw new BrowserProfileServiceError('invalid-input')
  const record = newBrowserProfile(name)

  await saveCatalog({ ...catalog, profiles: [...catalog.profiles, record] })
  try {
    await startProfile(record)
  } catch (error) {
    await deleteBrowserProfileUnlocked(record.id).catch(() => {})
    throw error
  }

  return profileFromRecord(record)
}

async function renameBrowserProfileUnlocked(
  profileId: string,
  name: string,
): Promise<BrowserProfile> {
  assertInitialized()
  const catalog = browserProfileCatalog()
  const index = catalog.profiles.findIndex((profile) => profile.id === profileId)

  if (index < 0) throw new BrowserProfileServiceError('profile-not-found')
  const current = catalog.profiles[index]
  const updated = {
    ...current,
    name: browserProfileName(name),
    updatedAt: new Date().toISOString(),
  }
  const profiles = catalog.profiles.with(index, updated)

  await saveCatalog({ ...catalog, profiles })
  const runtime = optionalBrowserRuntime(profileId)

  if (runtime) runtime.profile.name = updated.name

  return profileFromRecord(updated)
}

async function clearBrowserProfile(runtime: ReturnType<typeof browserRuntime>) {
  await disposeBrowserExtensions(runtime.profile.id)
  await runtime.session.closeAllConnections()
  await runtime.session.clearData({
    dataTypes: [
      'backgroundFetch',
      'cache',
      'cookies',
      'downloads',
      'fileSystems',
      'indexedDB',
      'localStorage',
      'serviceWorkers',
      'webSQL',
    ],
  })
  await runtime.session.clearStorageData()
  await runtime.session.cookies.flushStore()
}

async function deleteBrowserProfileUnlocked(profileId: string): Promise<void> {
  assertInitialized()
  if (profileId === defaultBrowserProfileId())
    throw new BrowserProfileServiceError('default-profile-immutable')
  const catalog = browserProfileCatalog()
  const profile = catalog.profiles.find((item) => item.id === profileId)

  if (!profile) throw new BrowserProfileServiceError('profile-not-found')
  if (browserProfileInUse(profileId)) throw new BrowserProfileServiceError('profile-in-use')
  const quarantined = {
    ...profile,
    state: 'quarantined' as const,
    updatedAt: new Date().toISOString(),
  }
  const withQuarantine = {
    ...catalog,
    profiles: catalog.profiles.with(
      catalog.profiles.findIndex((item) => item.id === profileId),
      quarantined,
    ),
  }

  await saveCatalog(withQuarantine)

  try {
    const runtime = optionalBrowserRuntime(profileId) ?? createBrowserRuntime(quarantined)

    // A retry after restart has no installed runtime. Install the cleanup-only runtime so
    // live use is checked against the same partition, without registering its extensions.
    installBrowserRuntime(runtime)
    runtime.profile.state = 'quarantined'
    if (browserProfileInUse(profileId)) throw new BrowserProfileServiceError('profile-in-use')
    await clearBrowserProfile(runtime)
    unregisterWebviewGuardProfile(runtime)

    await fs.rm(profilePaths(quarantined).profileRoot, {
      recursive: true,
      force: true,
    })
    const remaining = withQuarantine.profiles.filter((item) => item.id !== profileId)

    await saveCatalog({ ...withQuarantine, profiles: remaining })
    removeBrowserProfileRuntime(profileId)
  } catch (error) {
    if (error instanceof BrowserProfileServiceError) throw error
    logError('browser profile deletion failed:', error)
    throw new BrowserProfileServiceError('cleanup-failed')
  }
}

let profileMutationInFlight = false

async function profileMutation<T>(operation: () => Promise<T>): Promise<T> {
  if (profileMutationInFlight) throw new BrowserProfileServiceError('profile-in-use')
  profileMutationInFlight = true
  try {
    return await operation()
  } finally {
    profileMutationInFlight = false
  }
}

export function createBrowserProfile(name: string): Promise<BrowserProfile> {
  return profileMutation(() => createBrowserProfileUnlocked(name))
}

export function renameBrowserProfile(profileId: string, name: string): Promise<BrowserProfile> {
  return profileMutation(() => renameBrowserProfileUnlocked(profileId, name))
}

export function deleteBrowserProfile(profileId: string): Promise<void> {
  return profileMutation(() => deleteBrowserProfileUnlocked(profileId))
}

function flushBrowserProfileCookies(): Promise<void> {
  const runtimes = browserProfileRuntimes()

  return Promise.allSettled(runtimes.map((runtime) => runtime.session.cookies.flushStore())).then(
    (results) => {
      results.forEach((result, index) => {
        if (result.status === 'rejected')
          logError(
            `browser cookies for ${runtimes[index]?.profile.id} failed to flush:`,
            result.reason,
          )
      })
    },
  )
}

/** Starts cookie durability while quit can still close the windows that hold pending cookie writes. */
export function beginBrowserProfileCookieFlush(): void {
  quitCookieFlush = flushBrowserProfileCookies()
}

export async function shutdownBrowserProfiles(): Promise<void> {
  await (quitCookieFlush ?? flushBrowserProfileCookies())
  const runtimes = browserProfileRuntimes()

  await Promise.all(
    runtimes.map((runtime) =>
      disposeBrowserExtensions(runtime.profile.id).catch((error: unknown) => {
        logError(`browser extensions for ${runtime.profile.id} failed to shut down:`, error)
      }),
    ),
  )
}
