import { EventEmitter } from 'node:events'
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as BrowserSessions from './browser-sessions.ts'

const active = {
  id: 'default',
  name: 'Default',
  state: 'active' as const,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
}
const quarantined = {
  ...active,
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Old work',
  state: 'quarantined' as const,
}
const failedQuarantine = {
  ...quarantined,
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Failed deletion',
}
const inUseQuarantine = {
  ...quarantined,
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Still open',
}
const work = {
  ...active,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Work',
}
const catalog = {
  format: 'cerin-browser-profiles' as const,
  version: 1 as const,
  defaultProfileId: 'default',
  profiles: [active, work, quarantined, failedQuarantine, inUseQuarantine],
}
let catalogState = catalog
const registered: string[] = []
const installed: string[] = []
const order: string[] = []
const guarded: string[] = []
const createdRuntimeIds: string[] = []
const removedRuntimeIds: string[] = []
const removedRoots: string[] = []
const catalogWrites: string[][] = []
const flushCalls: string[] = []
const loggedErrors: unknown[][] = []
const runtimes = new Map<string, ReturnType<typeof runtimeFor>>()
const inUseAfterInstall = new Set<string>()
let failNextRm = false
let heldFlushId: string | undefined
let rejectHeldFlush: ((error: Error) => void) | undefined

type TestProfile = typeof active | typeof quarantined

function pathsFor(profile: TestProfile) {
  return {
    profile,
    profileRoot: '/synthetic/' + profile.id,
    extensionRoot: '/synthetic/extensions/' + profile.id,
    importRoot: '/synthetic/imports/' + profile.id,
    downloadDir: '/synthetic/downloads/' + profile.id,
  }
}

function runtimeFor(profile: TestProfile) {
  return {
    ...pathsFor(profile),
    session: {
      id: profile.id,
      closeAllConnections: async () => {
        order.push('connections:' + profile.id)
      },
      clearData: async () => {
        order.push('data:' + profile.id)
      },
      clearStorageData: async () => {
        order.push('storage:' + profile.id)
      },
      cookies: {
        flushStore: async () => {
          flushCalls.push(profile.id)
          order.push('flush:' + profile.id)
          if (heldFlushId === profile.id)
            await new Promise<void>((_resolve, reject) => {
              rejectHeldFlush = reject
            })
        },
      },
    },
  }
}
let guardInitializations = 0
let cookieInitializations = 0
let sessions: typeof BrowserSessions
let guard: ((event: Electron.Event, contents: Electron.WebContents) => void) | undefined

before(async () => {
  const app = Object.assign(new EventEmitter(), { getPath: () => '/synthetic/user-data' })

  mock.module('electron', {
    namedExports: {
      app,
      ipcMain: { handle: () => {} },
      session: { defaultSession: { setPermissionRequestHandler: () => {} } },
    },
  })
  mock.module('node:fs/promises', {
    defaultExport: {
      rm: async (at: string) => {
        removedRoots.push(at)
        order.push('rm:' + at)
        if (failNextRm) {
          failNextRm = false
          throw new Error('delete failed')
        }
      },
    },
  })
  mock.module('./browser-cookies/channels.ts', {
    namedExports: {
      browserCookieChannels: {},
      initBrowserCookieImports: async () => {
        cookieInitializations += 1
      },
    },
  })
  mock.module('./browser-extensions/channels.ts', {
    namedExports: { browserExtensionChannels: {} },
  })
  mock.module('./browser-extensions/host.ts', {
    namedExports: {
      disposeBrowserExtensions: async (id: string) => {
        order.push('dispose:' + id)
      },
      initBrowserExtensions: async (runtime: { profile: { id: string } }) => {
        app.emit('web-contents-created', {}, { id: runtime.profile.id })
        order.push('extensions:' + runtime.profile.id)
      },
    },
  })
  mock.module('./browser-extensions/log.ts', {
    namedExports: {
      logError: (...args: unknown[]) => {
        loggedErrors.push(args)
      },
    },
  })

  mock.module('./browser-profiles/runtime.ts', {
    namedExports: {
      browserProfileCatalog: () => catalogState,
      browserProfileInUse: (id: string) => inUseAfterInstall.has(id) && runtimes.has(id),
      browserProfileRuntimes: () => [...runtimes.values()],
      createBrowserRuntime: (profile: TestProfile) => {
        createdRuntimeIds.push(profile.id)

        return runtimeFor(profile)
      },
      defaultBrowserProfileId: () => 'default',
      installBrowserRuntime: (runtime: ReturnType<typeof runtimeFor>) => {
        runtimes.set(runtime.profile.id, runtime)
        installed.push(runtime.profile.id)
        order.push('install:' + runtime.profile.id)
      },
      optionalBrowserRuntime: (id: string) => runtimes.get(id) ?? null,
      profilePaths: pathsFor,
      removeBrowserProfileRuntime: (id: string) => {
        removedRuntimeIds.push(id)
        runtimes.delete(id)
      },
      setBrowserProfileCatalog: (next: typeof catalog) => {
        catalogState = next
      },
    },
  })
  mock.module('./browser-profiles/store.ts', {
    namedExports: {
      browserProfileName: (value: string) => value,
      newBrowserProfile: () => active,
      profileFromRecord: (record: typeof active) => record,
      readCatalog: async () => catalogState,
      writeCatalog: async (_userData: string, next: typeof catalog) => {
        catalogState = next
        catalogWrites.push(next.profiles.map((profile) => profile.id))
        order.push('catalog:' + next.profiles.map((profile) => profile.id).join(','))
      },
    },
  })
  mock.module('./media-permission.ts', {
    namedExports: { grantsMicrophone: () => false },
  })
  mock.module('./webview-guard.ts', {
    namedExports: {
      initWebviewGuard: () => {
        guardInitializations += 1
        order.push('guard')
        if (!guard) {
          guard = (_event, contents) => {
            guarded.push(String(contents.id))
            order.push('guarded:' + String(contents.id))
          }
          app.on('web-contents-created', guard)
        }
      },
      registerWebviewGuardProfile: (runtime: { profile: { id: string } }) => {
        registered.push(runtime.profile.id)
        order.push('register:' + runtime.profile.id)
      },
      unregisterWebviewGuardProfile: (runtime: { profile: { id: string } }) => {
        order.push('unregister:' + runtime.profile.id)
      },
    },
  })
  sessions = await import('./browser-sessions.ts')
})

test('startup guards extension-created contents in every active profile before extensions run', async () => {
  await sessions.initBrowserSessions()

  assert.deepEqual(installed, ['default', work.id])
  assert.deepEqual(registered, ['default', work.id])
  assert.deepEqual(order, [
    'register:default',
    'install:default',
    'guard',
    'guarded:default',
    'extensions:default',
    'register:' + work.id,
    'install:' + work.id,
    'guard',
    'guarded:' + work.id,
    'extensions:' + work.id,
  ])
  assert.deepEqual(guarded, ['default', work.id])
  assert.equal(guardInitializations, 2)
  assert.equal(cookieInitializations, 1)
  assert.equal(sessions.listBrowserProfiles()[0]?.id, 'default')
})

test('quit teardown waits for every profile cookie store and reports one failure', async () => {
  flushCalls.length = 0
  loggedErrors.length = 0
  heldFlushId = 'default'
  let settled = false

  sessions.beginBrowserProfileCookieFlush()
  await new Promise((resolve) => setImmediate(resolve))
  const shutdown = sessions.shutdownBrowserProfiles().then(() => {
    settled = true
  })

  assert.equal(settled, false)
  assert.deepEqual(flushCalls.toSorted(), ['default', work.id].toSorted())
  rejectHeldFlush?.(new Error('cookie flush failed'))
  await shutdown
  heldFlushId = undefined

  assert.equal(settled, true)
  assert.match(String(loggedErrors.at(-1)?.[0]), /default failed to flush/u)
})

test('a quarantined profile absent after restart is fully cleaned before metadata removal', async () => {
  createdRuntimeIds.length = 0
  removedRoots.length = 0
  removedRuntimeIds.length = 0
  catalogWrites.length = 0
  order.length = 0

  await sessions.deleteBrowserProfile(quarantined.id)

  const removedAt = order.indexOf('rm:/synthetic/' + quarantined.id)
  const metadataAt = order.findLastIndex((entry) => entry.startsWith('catalog:'))

  assert.equal(runtimes.has(quarantined.id), false)
  assert.deepEqual(createdRuntimeIds, [quarantined.id])
  assert.deepEqual(removedRoots, ['/synthetic/' + quarantined.id])
  assert.deepEqual(removedRuntimeIds, [quarantined.id])
  assert.deepEqual(
    catalogState.profiles.map((profile) => profile.id),
    ['default', work.id, failedQuarantine.id, inUseQuarantine.id],
  )
  assert.deepEqual(catalogWrites.at(-1), [
    'default',
    work.id,
    failedQuarantine.id,
    inUseQuarantine.id,
  ])
  assert.ok(removedAt >= 0 && removedAt < metadataAt)
  assert.deepEqual(
    order.filter((entry) => entry.startsWith('rm:')),
    ['rm:/synthetic/' + quarantined.id],
  )
  assert.equal(runtimes.has('default'), true)
  assert.equal(runtimes.has(work.id), true)
})

test('a cleanup runtime still refuses live use after restart', async () => {
  catalogWrites.length = 0
  removedRoots.length = 0
  inUseAfterInstall.add(inUseQuarantine.id)

  await assert.rejects(sessions.deleteBrowserProfile(inUseQuarantine.id), {
    code: 'profile-in-use',
  })

  assert.deepEqual(removedRoots, [])
  assert.equal(runtimes.get(inUseQuarantine.id)?.profile.state, 'quarantined')
  assert.equal(
    catalogState.profiles.find((profile) => profile.id === inUseQuarantine.id)?.state,
    'quarantined',
  )
  assert.equal(catalogWrites.length, 1)
})

test('a cleanup failure keeps the profile quarantined and returns no success', async () => {
  catalogWrites.length = 0
  removedRoots.length = 0
  removedRuntimeIds.length = 0
  loggedErrors.length = 0
  order.length = 0
  failNextRm = true

  await assert.rejects(sessions.deleteBrowserProfile(failedQuarantine.id), {
    code: 'cleanup-failed',
  })

  const retained = catalogState.profiles.find((profile) => profile.id === failedQuarantine.id)

  assert.equal(retained?.state, 'quarantined')
  assert.deepEqual(removedRoots, ['/synthetic/' + failedQuarantine.id])
  assert.equal(runtimes.get(failedQuarantine.id)?.profile.state, 'quarantined')
  assert.equal(removedRuntimeIds.includes(failedQuarantine.id), false)
  assert.deepEqual(catalogWrites, [['default', work.id, failedQuarantine.id, inUseQuarantine.id]])
  assert.match(String(loggedErrors.at(-1)?.[0]), /deletion failed/u)
  assert.equal(
    order
      .slice(order.indexOf('rm:/synthetic/' + failedQuarantine.id) + 1)
      .some((entry) => entry.startsWith('catalog:')),
    false,
  )
})
