import { createDecipheriv, createHash, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

import {
  CookieImportError,
  MAX_COOKIE_COUNT,
  MAX_COOKIE_NAME_CHARS,
  MAX_COOKIE_SCOPE_CHARS,
  MAX_COOKIE_VALUE_BYTES,
  hasAsciiControl,
  normalizeCookie,
} from './types.ts'

import type { BrowserCookieRecord, BrowserCookieSameSite, ParsedCookies } from './types.ts'

const REQUIRED_COLUMNS = [
  'creation_utc',
  'host_key',
  'top_frame_site_key',
  'name',
  'value',
  'encrypted_value',
  'path',
  'expires_utc',
  'is_secure',
  'is_httponly',
  'last_access_utc',
  'has_expires',
  'is_persistent',
  'priority',
  'samesite',
  'source_scheme',
  'source_port',
  'last_update_utc',
  'source_type',
  'has_cross_site_ancestor',
] as const

export type ChromeRow = {
  host_key: unknown
  top_frame_site_key: unknown
  name: unknown
  value: unknown
  encrypted_value: unknown
  path: unknown
  expires_utc: unknown
  is_secure: unknown
  is_httponly: unknown
  has_expires: unknown
  samesite: unknown
  source_scheme: unknown
  has_cross_site_ancestor: unknown
}

function sameSite(value: unknown): BrowserCookieSameSite {
  if (value === -1 || value === -1n) return 'unspecified'
  if (value === 0 || value === 0n) return 'no_restriction'
  if (value === 1 || value === 1n) return 'lax'
  if (value === 2 || value === 2n) return 'strict'

  throw new CookieImportError('source-unsupported')
}

function chromeTime(value: unknown, present: unknown): number | undefined {
  if (present !== 0 && present !== 1 && present !== 0n && present !== 1n)
    throw new CookieImportError('source-unsupported')
  if (present === 0 || present === 0n) return undefined
  if (typeof value === 'bigint' && value > 0n) return Number(value / 1_000_000n) - 11_644_473_600
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
    return Math.floor(value / 1_000_000 - 11_644_473_600)

  throw new CookieImportError('source-corrupt')
}

function chromeValue(value: unknown, encrypted: unknown): { value: string; encrypted: boolean } {
  if (typeof value !== 'string') throw new CookieImportError('source-corrupt')
  if (!(encrypted instanceof Uint8Array)) throw new CookieImportError('source-corrupt')
  if (value.length > 0 && encrypted.byteLength > 0)
    throw new CookieImportError('source-unsupported')
  if (value.length > 0) {
    if (Buffer.byteLength(value, 'utf8') > MAX_COOKIE_VALUE_BYTES)
      throw new CookieImportError('source-too-large')

    return { value, encrypted: false }
  }
  if (encrypted.byteLength === 0) return { value: '', encrypted: false }
  if (
    encrypted.byteLength < 19 ||
    encrypted.byteLength > MAX_COOKIE_VALUE_BYTES + 48 ||
    (encrypted.byteLength - 3) % 16 !== 0 ||
    !Buffer.from(encrypted.buffer, encrypted.byteOffset, encrypted.byteLength)
      .subarray(0, 3)
      .equals(Buffer.from('v10'))
  )
    throw new CookieImportError('source-unsupported')

  return { value: '', encrypted: true }
}

function decryptValue(blob: Uint8Array, host: string, key: Buffer): string {
  const bytes = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength)
  const decipher = createDecipheriv('aes-128-cbc', key, Buffer.from(' '.repeat(16)))
  let plain: Buffer

  try {
    plain = Buffer.concat([decipher.update(bytes.subarray(3)), decipher.final()])
  } catch {
    throw new CookieImportError('source-unsupported')
  }
  try {
    if (plain.length < 32) throw new CookieImportError('source-unsupported')
    const expected = createHash('sha256').update(host, 'utf8').digest()
    const actual = plain.subarray(0, 32)

    if (!timingSafeEqual(expected, actual)) throw new CookieImportError('source-permission-denied')
    const valueBytes = plain.subarray(32)

    if (valueBytes.byteLength > MAX_COOKIE_VALUE_BYTES)
      throw new CookieImportError('source-too-large')
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(valueBytes)
    } catch {
      throw new CookieImportError('source-corrupt')
    }
  } finally {
    plain.fill(0)
  }
}

function checkedString(value: unknown, limit: number): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > limit ||
    hasAsciiControl(value)
  )
    throw new CookieImportError('source-corrupt')

  return value
}

function cookieFromRow(
  row: ChromeRow,
  decrypted: (blob: Uint8Array, host: string) => string,
): BrowserCookieRecord {
  if (
    typeof row.top_frame_site_key !== 'string' ||
    row.top_frame_site_key !== '' ||
    (row.has_cross_site_ancestor !== 0 &&
      row.has_cross_site_ancestor !== 0n &&
      row.has_cross_site_ancestor !== 1 &&
      row.has_cross_site_ancestor !== 1n)
  )
    throw new CookieImportError('source-unsupported')
  const host = checkedString(row.host_key, MAX_COOKIE_SCOPE_CHARS)
  const name = checkedString(row.name, MAX_COOKIE_NAME_CHARS)
  const cookiePath = checkedString(row.path, MAX_COOKIE_SCOPE_CHARS)

  if (row.is_secure !== 0 && row.is_secure !== 1 && row.is_secure !== 0n && row.is_secure !== 1n)
    throw new CookieImportError('source-unsupported')
  if (
    row.is_httponly !== 0 &&
    row.is_httponly !== 1 &&
    row.is_httponly !== 0n &&
    row.is_httponly !== 1n
  )
    throw new CookieImportError('source-unsupported')
  if (
    row.source_scheme !== 0 &&
    row.source_scheme !== 1 &&
    row.source_scheme !== 2 &&
    row.source_scheme !== 0n &&
    row.source_scheme !== 1n &&
    row.source_scheme !== 2n
  )
    throw new CookieImportError('source-unsupported')
  const value = chromeValue(row.value, row.encrypted_value)
  const plaintext = value.encrypted
    ? decrypted(row.encrypted_value as Uint8Array, host)
    : value.value

  return normalizeCookie({
    name,
    value: plaintext,
    domain: host,
    path: cookiePath,
    secure: row.is_secure === 1 || row.is_secure === 1n,
    httpOnly: row.is_httponly === 1 || row.is_httponly === 1n,
    expirationDate: chromeTime(row.expires_utc, row.has_expires),
    sameSite: sameSite(row.samesite),
  })
}

export function readChromeRows(file: string): ChromeRow[] {
  const database = new DatabaseSync(file, { readOnly: true, readBigInts: true })

  try {
    const meta = database
      .prepare("SELECT key, value FROM meta WHERE key IN ('version', 'last_compatible_version')")
      .all() as { key?: unknown; value?: unknown }[]
    const versions = new Map(meta.map((row) => [row.key, row.value]))

    if (versions.get('version') !== '24' || versions.get('last_compatible_version') !== '24')
      throw new CookieImportError('source-unsupported')
    const columns = database.prepare('PRAGMA table_info(cookies)').all() as {
      name?: unknown
    }[]
    const names = new Set(columns.map((column) => column.name))

    if (
      names.size !== REQUIRED_COLUMNS.length ||
      REQUIRED_COLUMNS.some((column) => !names.has(column))
    )
      throw new CookieImportError('source-unsupported')
    const count = database.prepare('SELECT COUNT(*) AS count FROM cookies').get() as
      { count?: unknown } | undefined

    if (
      (typeof count?.count !== 'number' && typeof count?.count !== 'bigint') ||
      Number(count.count) > MAX_COOKIE_COUNT
    )
      throw new CookieImportError('source-too-large')

    return database
      .prepare(
        `SELECT host_key, top_frame_site_key, name, value, encrypted_value, path,
          expires_utc, is_secure, is_httponly, has_expires, samesite, source_scheme,
          has_cross_site_ancestor FROM cookies`,
      )
      .all() as ChromeRow[]
  } catch (error) {
    if (error instanceof CookieImportError) throw error

    throw new CookieImportError('source-corrupt')
  } finally {
    database.close()
  }
}

/** Validates every row before the Keychain is touched and says whether a key is needed. */
export function preflightChromeRows(rows: ChromeRow[]): boolean {
  let needsKey = false

  for (const row of rows) {
    cookieFromRow(row, () => '')
    needsKey ||= chromeValue(row.value, row.encrypted_value).encrypted
  }

  return needsKey
}

export function parseChromeRows(rows: ChromeRow[], key: Buffer | null): ParsedCookies {
  const cookies: BrowserCookieRecord[] = []
  let skipped = 0

  for (const row of rows) {
    const cookie = cookieFromRow(row, (blob, host) => {
      if (!key) throw new CookieImportError('source-permission-denied')

      return decryptValue(blob, host, key)
    })

    if (cookie.expirationDate !== undefined && cookie.expirationDate <= Date.now() / 1000) {
      skipped += 1
      continue
    }
    cookies.push(cookie)
  }

  return { cookies, skipped }
}
