import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import {
  BROWSER_PROFILE_CATALOG_FORMAT,
  BROWSER_PROFILE_CATALOG_VERSION,
  BrowserProfileStoreError,
  catalogPath,
  defaultCatalog,
  newBrowserProfile,
  parseCatalog,
  profilePartition,
  readCatalog,
} from './store.ts'

const root = mkdtempSync(path.join(tmpdir(), 'profile-store-'))

after(() => rmSync(root, { recursive: true, force: true }))

test('the legacy default keeps the exact browser partition and a UUID derives its own', () => {
  const id = randomUUID()

  assert.equal(profilePartition('default'), 'persist:browser')
  assert.equal(profilePartition(id), `persist:cerin-browser-${id}`)
  assert.throws(() => profilePartition('../default'), BrowserProfileStoreError)
  assert.throws(() => profilePartition('persist:browser'), BrowserProfileStoreError)
})

test('catalog records cannot smuggle a partition or other unknown authority', () => {
  const catalog = defaultCatalog()
  const forged = {
    ...catalog,
    profiles: [
      {
        ...catalog.profiles[0],
        partition: 'persist:browser',
      },
    ],
  }

  assert.throws(() => parseCatalog(JSON.stringify(forged)), BrowserProfileStoreError)
})

test('catalog requires one active legacy default and unique canonical UUIDs', () => {
  const catalog = defaultCatalog()
  const id = randomUUID()
  const valid = {
    ...catalog,
    profiles: [
      ...catalog.profiles,
      {
        id,
        name: 'Work',
        state: 'active' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
  }

  assert.equal(parseCatalog(JSON.stringify(valid)).profiles.length, 2)
  assert.throws(
    () =>
      parseCatalog(JSON.stringify({ ...valid, profiles: [...valid.profiles, valid.profiles[1]] })),
    BrowserProfileStoreError,
  )
  assert.throws(
    () =>
      parseCatalog(
        JSON.stringify({
          ...valid,
          profiles: valid.profiles.map((item) => ({ ...item, id: 'default' })),
        }),
      ),
    BrowserProfileStoreError,
  )
  assert.throws(
    () =>
      parseCatalog(
        JSON.stringify({
          ...valid,
          profiles: valid.profiles.map((item) =>
            item.id === 'default' ? { ...item, state: 'quarantined' } : item,
          ),
        }),
      ),
    BrowserProfileStoreError,
  )
  assert.throws(
    () =>
      parseCatalog(
        JSON.stringify({
          ...valid,
          profiles: valid.profiles.map((item) =>
            item.id === id ? { ...item, id: 'not-a-uuid' } : item,
          ),
        }),
      ),
    BrowserProfileStoreError,
  )
})

test('an absent catalog creates only the clean default and an existing corrupt catalog is untouched', async () => {
  const userData = path.join(root, 'fresh')
  const catalog = await readCatalog(userData)

  assert.equal(catalog.profiles.length, 1)
  assert.equal(catalog.profiles[0].id, 'default')
  assert.equal(statSync(catalogPath(userData)).mode & 0o777, 0o600)

  const corruptRoot = path.join(root, 'corrupt')
  const file = catalogPath(corruptRoot)
  const dir = path.dirname(file)

  mkdirSync(dir, { recursive: true })
  const corrupt = `{"format":"${BROWSER_PROFILE_CATALOG_FORMAT}","version":${BROWSER_PROFILE_CATALOG_VERSION},"defaultProfileId":"default","profiles":[]}`

  writeFileSync(file, corrupt)
  await assert.rejects(readCatalog(corruptRoot), BrowserProfileStoreError)
  assert.equal(readFileSync(file, 'utf8'), corrupt)
})

test('new profiles use canonical generated IDs and reject control characters', () => {
  const profile = newBrowserProfile(' Research ')

  assert.equal(profile.name, 'Research')
  assert.match(profile.id, /^[0-9a-f-]{36}$/u)
  assert.throws(() => newBrowserProfile('\nunsafe'))
  assert.throws(() => newBrowserProfile('x'.repeat(81)))
})
