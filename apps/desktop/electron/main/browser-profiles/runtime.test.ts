import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as Runtime from './runtime.ts'

const all: object[] = []
const sessions = new Map<string, object>()
let runtime: typeof Runtime

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: {
        getPath: (name: string) =>
          name === 'downloads' ? '/Users/synthetic/Downloads' : '/Users/synthetic/Cerin',
      },
      session: {
        fromPartition: (partition: string) => {
          let found = sessions.get(partition)

          if (!found) {
            found = { partition, isPersistent: () => true }
            sessions.set(partition, found)
          }

          return found
        },
      },
      webContents: {
        getAllWebContents: () => all,
      },
    },
  })
  runtime = await import('./runtime.ts')
})

test('profile sessions, roots, downloads and reverse lookup derive from the canonical ID', () => {
  runtime.clearBrowserProfileRuntimeForTests()
  const id = '11111111-1111-4111-8111-111111111111'
  const profiles = [
    {
      id: 'default',
      name: 'Default',
      state: 'active' as const,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    },
    {
      id,
      name: 'Work',
      state: 'active' as const,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    },
  ]

  runtime.setBrowserProfileCatalog({
    format: 'cerin-browser-profiles',
    version: 1,
    defaultProfileId: 'default',
    profiles,
  })
  const legacy = runtime.createBrowserRuntime(profiles[0])
  const work = runtime.createBrowserRuntime(profiles[1])

  runtime.installBrowserRuntime(legacy)
  runtime.installBrowserRuntime(work)
  assert.equal((legacy.session as unknown as { partition: string }).partition, 'persist:browser')
  assert.equal(
    (work.session as unknown as { partition: string }).partition,
    `persist:cerin-browser-${id}`,
  )
  assert.equal(legacy.extensionRoot, '/Users/synthetic/Cerin/browser-extensions')
  assert.equal(
    work.extensionRoot,
    `/Users/synthetic/Cerin/browser-profiles/${id}/browser-extensions`,
  )
  assert.equal(legacy.downloadDir, '/Users/synthetic/Downloads')
  assert.equal(work.downloadDir, `/Users/synthetic/Downloads/Cerin Profiles/${id}`)
  assert.equal(runtime.browserRuntimeForSession(work.session as never)?.profile.id, id)
  assert.equal(runtime.browserPartitionProfile(`persist:cerin-browser-${id}`)?.profile.id, id)
})

test('unknown and quarantined IDs fail closed and activities block deletion', () => {
  runtime.clearBrowserProfileRuntimeForTests()
  const id = '22222222-2222-4222-8222-222222222222'
  const profile = {
    id,
    name: 'Work',
    state: 'active' as const,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  }
  const work = runtime.createBrowserRuntime(profile)

  runtime.installBrowserRuntime(work)
  assert.throws(() => runtime.browserRuntime('missing'), /profile-not-found/u)
  const release = runtime.acquireBrowserProfileActivity(id)

  assert.equal(runtime.browserProfileInUse(id), true)
  release()
  release()
  assert.equal(runtime.browserProfileInUse(id), false)
  all.push({ isDestroyed: () => false, session: work.session })
  assert.equal(runtime.browserProfileInUse(id), true)
  all.length = 0
  work.profile.state = 'quarantined'
  assert.throws(() => runtime.browserRuntime(id), /profile-unavailable/u)
})
