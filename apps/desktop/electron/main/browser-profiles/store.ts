import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { BrowserProfile } from '../../../src/api/browser-profiles.ts'

export const BROWSER_PROFILE_CATALOG_FORMAT = 'cerin-browser-profiles'
export const BROWSER_PROFILE_CATALOG_VERSION = 1
export const DEFAULT_BROWSER_PROFILE_ID = 'default'
export const LEGACY_BROWSER_PARTITION = 'persist:browser'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const NAME_LIMIT = 80

function hasAsciiControl(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0)

    if (code <= 0x1f || code === 0x7f) return true
  }

  return false
}

export type BrowserProfileRecord = {
  id: string
  name: string
  state: 'active' | 'quarantined'
  createdAt: string
  updatedAt: string
}

export type BrowserProfileCatalog = {
  format: typeof BROWSER_PROFILE_CATALOG_FORMAT
  version: typeof BROWSER_PROFILE_CATALOG_VERSION
  defaultProfileId: typeof DEFAULT_BROWSER_PROFILE_ID
  profiles: BrowserProfileRecord[]
}

export class BrowserProfileStoreError extends Error {
  readonly code: 'catalog-corrupt' | 'catalog-write-failed'

  constructor(code: BrowserProfileStoreError['code']) {
    super(code)
    this.code = code
  }
}

export const catalogPath = (userData: string) =>
  path.join(userData, 'browser-profiles', 'profiles.v1.json')

export function profilePartition(id: string): string {
  if (id === DEFAULT_BROWSER_PROFILE_ID) return LEGACY_BROWSER_PARTITION
  if (!UUID.test(id)) throw new BrowserProfileStoreError('catalog-corrupt')

  return `persist:cerin-browser-${id}`
}

export function profileFromRecord(record: BrowserProfileRecord): BrowserProfile {
  return {
    ...record,
    partition: profilePartition(record.id),
    isDefault: record.id === DEFAULT_BROWSER_PROFILE_ID,
  }
}

export function browserProfileName(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Browser profile name must be a string')
  if (hasAsciiControl(value)) throw new TypeError('Browser profile name is invalid')
  const name = value.trim()

  if (name.length === 0 || name.length > NAME_LIMIT)
    throw new TypeError('Browser profile name is invalid')

  return name
}

function timestamp(value: unknown): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))
    throw new BrowserProfileStoreError('catalog-corrupt')

  return value
}

function record(value: unknown): BrowserProfileRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BrowserProfileStoreError('catalog-corrupt')
  const item = value as Record<string, unknown>
  const id = item.id

  if (
    Object.keys(item).some(
      (key) => !['id', 'name', 'state', 'createdAt', 'updatedAt'].includes(key),
    ) ||
    typeof id !== 'string' ||
    (id !== DEFAULT_BROWSER_PROFILE_ID && !UUID.test(id)) ||
    typeof item.name !== 'string' ||
    browserProfileName(item.name) !== item.name ||
    (item.state !== 'active' && item.state !== 'quarantined')
  )
    throw new BrowserProfileStoreError('catalog-corrupt')

  return {
    id,
    name: item.name,
    state: item.state,
    createdAt: timestamp(item.createdAt),
    updatedAt: timestamp(item.updatedAt),
  }
}

export function parseCatalog(text: string): BrowserProfileCatalog {
  let parsed: unknown

  try {
    parsed = JSON.parse(text)
  } catch {
    throw new BrowserProfileStoreError('catalog-corrupt')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new BrowserProfileStoreError('catalog-corrupt')
  const value = parsed as Record<string, unknown>

  if (
    value.format !== BROWSER_PROFILE_CATALOG_FORMAT ||
    value.version !== BROWSER_PROFILE_CATALOG_VERSION ||
    value.defaultProfileId !== DEFAULT_BROWSER_PROFILE_ID ||
    Object.keys(value).some(
      (key) => !['format', 'version', 'defaultProfileId', 'profiles'].includes(key),
    ) ||
    !Array.isArray(value.profiles)
  )
    throw new BrowserProfileStoreError('catalog-corrupt')

  const profiles = value.profiles.map(record)
  const ids = new Set(profiles.map((profile) => profile.id))
  const defaults = profiles.filter((profile) => profile.id === DEFAULT_BROWSER_PROFILE_ID)

  if (ids.size !== profiles.length || defaults.length !== 1 || defaults[0].state !== 'active')
    throw new BrowserProfileStoreError('catalog-corrupt')

  return {
    format: BROWSER_PROFILE_CATALOG_FORMAT,
    version: BROWSER_PROFILE_CATALOG_VERSION,
    defaultProfileId: DEFAULT_BROWSER_PROFILE_ID,
    profiles,
  }
}

export function defaultCatalog(now = new Date()): BrowserProfileCatalog {
  const at = now.toISOString()

  return {
    format: BROWSER_PROFILE_CATALOG_FORMAT,
    version: BROWSER_PROFILE_CATALOG_VERSION,
    defaultProfileId: DEFAULT_BROWSER_PROFILE_ID,
    profiles: [
      {
        id: DEFAULT_BROWSER_PROFILE_ID,
        name: 'default',
        state: 'active',
        createdAt: at,
        updatedAt: at,
      },
    ],
  }
}

export async function readCatalog(userData: string): Promise<BrowserProfileCatalog> {
  const file = catalogPath(userData)

  try {
    const info = await lstat(file)

    if (info.isSymbolicLink() || !info.isFile())
      throw new BrowserProfileStoreError('catalog-corrupt')

    return parseCatalog(await readFile(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    const catalog = defaultCatalog()

    await writeCatalog(userData, catalog)

    return catalog
  }
}

export async function writeCatalog(
  userData: string,
  catalog: BrowserProfileCatalog,
): Promise<void> {
  const file = catalogPath(userData)
  const dir = path.dirname(file)
  const staging = path.join(dir, `.profiles-${randomUUID()}.tmp`)

  await mkdir(dir, { recursive: true, mode: 0o700 })
  try {
    await writeFile(staging, JSON.stringify(catalog, null, 2), { mode: 0o600, flag: 'wx' })
    await rename(staging, file)
  } catch {
    throw new BrowserProfileStoreError('catalog-write-failed')
  } finally {
    await rm(staging, { force: true }).catch(() => undefined)
  }
}

export function newBrowserProfile(name: string, now = new Date()): BrowserProfileRecord {
  const at = now.toISOString()

  return {
    id: randomUUID(),
    name: browserProfileName(name),
    state: 'active',
    createdAt: at,
    updatedAt: at,
  }
}
