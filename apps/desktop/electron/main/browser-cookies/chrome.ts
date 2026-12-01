import { createHash, pbkdf2Sync, randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

import { keychainFor, secureStorageEnabled } from '../../auth/token-store.ts'

import { parseChromeRows, preflightChromeRows, readChromeRows } from './chrome-database.ts'
import { CookieImportError, hasAsciiControl } from './types.ts'
import type { ParsedCookies } from './types.ts'
import type { BrowserCookieSourceCandidate } from '../../../src/api/browser-profiles.ts'

const MAX_CHROME_DB_BYTES = 64 * 1024 * 1024
const MAX_SNAPSHOT_AGE_MS = 24 * 60 * 60_000

export type ChromeKeyProvider = () => Promise<string | null>
export type ChromeCookies = ParsedCookies
export type ChromeProfileCandidate = BrowserCookieSourceCandidate & { directory: string }

const chromeRoot = (home: string) =>
  path.join(home, 'Library', 'Application Support', 'Google', 'Chrome')

const candidateId = (directory: string) =>
  createHash('sha256').update(`chrome:\0${directory}`, 'utf8').digest('hex').slice(0, 32)

function profileDirectory(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 256 &&
    value !== '.' &&
    value !== '..' &&
    path.basename(value) === value &&
    !value.includes('/') &&
    !value.includes('\\') &&
    !hasAsciiControl(value)
  )
}

function label(value: unknown, fallback: string) {
  if (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 120 &&
    !hasAsciiControl(value)
  )
    return value.trim()

  return fallback
}

/** Reads Chrome's profile names and paths, but none of its cookie values or keys. */
export async function discoverChromeProfiles(
  home = os.homedir(),
): Promise<ChromeProfileCandidate[]> {
  if (process.platform !== 'darwin') return []
  const root = chromeRoot(home)
  let localState: unknown

  try {
    localState = JSON.parse(await readFile(path.join(root, 'Local State'), 'utf8'))
  } catch {
    return []
  }
  if (!localState || typeof localState !== 'object' || Array.isArray(localState)) return []
  const profile = (localState as { profile?: unknown }).profile

  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return []
  const cache = (profile as { info_cache?: unknown }).info_cache

  if (!cache || typeof cache !== 'object' || Array.isArray(cache)) return []
  const candidates: ChromeProfileCandidate[] = []

  for (const [directory, raw] of Object.entries(cache as Record<string, unknown>)) {
    if (!profileDirectory(directory)) continue
    const cookieFile = path.join(root, directory, 'Cookies')
    const available =
      secureStorageEnabled() && (await lstat(cookieFile).catch(() => null))?.isFile()
    const info = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}

    candidates.push({
      id: candidateId(directory),
      label: label((info as { name?: unknown }).name, directory),
      source: 'chrome',
      available: Boolean(available),
      reason: available ? null : 'source-unavailable',
      directory,
    })
  }

  return candidates.toSorted((left, right) => left.label.localeCompare(right.label))
}

async function defaultChromeKey(): Promise<string | null> {
  if (!secureStorageEnabled()) throw new CookieImportError('source-unavailable')

  try {
    return await keychainFor('Chrome Safe Storage').get('Chrome')
  } catch {
    throw new CookieImportError('source-permission-denied')
  }
}

function sourceKey(password: string): Buffer {
  const bytes = Buffer.from(password, 'utf8')

  try {
    return pbkdf2Sync(bytes, 'saltysalt', 1003, 16, 'sha1')
  } finally {
    bytes.fill(0)
  }
}

async function snapshotDatabase(sourceFile: string, snapshot: string) {
  const source = new DatabaseSync(sourceFile, { readOnly: true })

  try {
    await backup(source, snapshot)
  } finally {
    source.close()
  }
  await chmod(snapshot, 0o600)
}

/** Backs up and parses one approved Chrome profile without modifying its source database. */
export async function readChromeCookies(
  candidate: ChromeProfileCandidate,
  importRoot: string,
  readKey: ChromeKeyProvider = defaultChromeKey,
  home = os.homedir(),
): Promise<ChromeCookies> {
  if (process.platform !== 'darwin') throw new CookieImportError('source-unavailable')
  const current = (await discoverChromeProfiles(home)).find((item) => item.id === candidate.id)

  if (!current || current.directory !== candidate.directory)
    throw new CookieImportError('source-unavailable')
  const profileRoot = path.join(chromeRoot(home), current.directory)
  const sourceFile = path.join(profileRoot, 'Cookies')
  const profileInfo = await lstat(profileRoot).catch(() => null)
  const fileInfo = await lstat(sourceFile).catch(() => null)

  if (!profileInfo?.isDirectory() || profileInfo.isSymbolicLink())
    throw new CookieImportError('source-permission-denied')
  if (!fileInfo?.isFile() || fileInfo.isSymbolicLink())
    throw new CookieImportError('source-unavailable')
  if (fileInfo.size > MAX_CHROME_DB_BYTES) throw new CookieImportError('source-too-large')
  const work = path.join(importRoot, `.chrome-${randomUUID()}`)
  const snapshot = path.join(work, 'Cookies')
  let result: ParsedCookies | null = null
  let failure: unknown = null

  try {
    await mkdir(work, { recursive: true, mode: 0o700 })
    await snapshotDatabase(sourceFile, snapshot)
    const rows = readChromeRows(snapshot)
    const needsKey = preflightChromeRows(rows)
    let key: Buffer | null = null

    if (needsKey) {
      const password = await readKey()

      if (!password) throw new CookieImportError('source-permission-denied')
      key = sourceKey(password)
    }
    try {
      result = parseChromeRows(rows, key)
    } finally {
      key?.fill(0)
    }
  } catch (error) {
    failure = error
  }

  let cleanupFailed = false

  await rm(work, { recursive: true, force: true }).catch(() => {
    cleanupFailed = true
  })
  if (cleanupFailed) throw new CookieImportError('cleanup-failed')
  if (failure instanceof CookieImportError) throw failure
  if (failure) throw new CookieImportError('source-corrupt')
  if (result) return result

  throw new CookieImportError('source-corrupt')
}

/** Removes only stale Cerin-owned Chrome snapshot directories. */
export async function cleanStaleChromeImports(importRoot: string): Promise<void> {
  const entries = await readdir(importRoot, { withFileTypes: true }).catch(() => [])
  const now = Date.now()

  for (const entry of entries) {
    if (!entry.name.startsWith('.chrome-') || !entry.isDirectory()) continue
    const target = path.join(importRoot, entry.name)
    const info = await lstat(target).catch(() => null)

    if (!info || info.isSymbolicLink() || now - info.mtimeMs < MAX_SNAPSHOT_AGE_MS) continue
    await rm(target, { recursive: true, force: true }).catch(() => undefined)
  }
}
