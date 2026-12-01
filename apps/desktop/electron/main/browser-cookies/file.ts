import {
  CookieImportError,
  MAX_COOKIE_COUNT,
  MAX_COOKIE_FILE_BYTES,
  MAX_COOKIE_NAME_CHARS,
  MAX_COOKIE_SCOPE_CHARS,
  MAX_COOKIE_VALUE_BYTES,
  normalizeCookie,
} from './types.ts'

import type { BrowserCookieRecord, BrowserCookieSameSite, ParsedCookies } from './types.ts'

const CERIN_FORMAT = 'cerin-browser-cookies'
const CERIN_VERSION = 1
const CERIN_KEYS = new Set([
  'name',
  'value',
  'domain',
  'path',
  'secure',
  'httpOnly',
  'expirationDate',
  'sameSite',
])
const PLAYWRIGHT_KEYS = new Set([
  'name',
  'value',
  'domain',
  'path',
  'expires',
  'httpOnly',
  'secure',
  'sameSite',
])

function exactKeys(value: Record<string, unknown>, allowed: Set<string>) {
  if (Object.keys(value).some((key) => !allowed.has(key)))
    throw new CookieImportError('source-unsupported')
}

function textFile(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_COOKIE_FILE_BYTES) throw new CookieImportError('source-too-large')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new CookieImportError('source-corrupt')
  }
}

function playwrightSameSite(value: unknown): BrowserCookieSameSite {
  if (value === undefined || value === null) return 'unspecified'
  if (value === 'None') return 'no_restriction'
  if (value === 'Lax') return 'lax'
  if (value === 'Strict') return 'strict'

  throw new CookieImportError('source-unsupported')
}

function cerinCookies(value: Record<string, unknown>): ParsedCookies {
  if (
    value.format !== CERIN_FORMAT ||
    value.version !== CERIN_VERSION ||
    !Array.isArray(value.cookies) ||
    Object.keys(value).some((key) => !['format', 'version', 'cookies'].includes(key))
  )
    throw new CookieImportError('source-unsupported')
  if (value.cookies.length > MAX_COOKIE_COUNT) throw new CookieImportError('source-too-large')

  const cookies: BrowserCookieRecord[] = []
  let skipped = 0

  for (const raw of value.cookies) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new CookieImportError('source-corrupt')
    const input = raw as Record<string, unknown>

    exactKeys(input, CERIN_KEYS)
    const cookie = normalizeCookie({
      name: input.name,
      value: input.value,
      domain: input.domain,
      path: input.path,
      secure: input.secure,
      httpOnly: input.httpOnly,
      expirationDate: input.expirationDate,
      sameSite: input.sameSite,
    })

    if (cookie.expirationDate !== undefined && cookie.expirationDate <= Date.now() / 1000) {
      skipped += 1
      continue
    }
    cookies.push(cookie)
  }

  return { cookies, skipped }
}

function playwrightCookies(value: Record<string, unknown>): ParsedCookies {
  const keys = Object.keys(value)
  const allowed = new Set(['cookies', 'origins'])

  if (
    !Array.isArray(value.cookies) ||
    keys.some((key) => !allowed.has(key)) ||
    (value.origins !== undefined && !Array.isArray(value.origins))
  )
    throw new CookieImportError('source-unsupported')
  if (value.cookies.length > MAX_COOKIE_COUNT) throw new CookieImportError('source-too-large')

  const cookies: BrowserCookieRecord[] = []
  let skipped = 0

  for (const raw of value.cookies) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new CookieImportError('source-corrupt')
    const input = raw as Record<string, unknown>

    exactKeys(input, PLAYWRIGHT_KEYS)
    if (typeof input.expires !== 'number' || !Number.isFinite(input.expires) || input.expires < -1)
      throw new CookieImportError('source-unsupported')
    const normalized = normalizeCookie({
      name: input.name,
      value: input.value,
      domain: input.domain,
      path: input.path,
      secure: input.secure,
      httpOnly: input.httpOnly,
      expirationDate: input.expires === -1 ? undefined : input.expires,
      sameSite: playwrightSameSite(input.sameSite),
    })

    if (normalized.expirationDate !== undefined && normalized.expirationDate <= Date.now() / 1000) {
      skipped += 1
      continue
    }
    cookies.push(normalized)
  }

  return { cookies, skipped }
}

export function parseCookieJson(bytes: Uint8Array): ParsedCookies {
  let value: unknown

  try {
    value = JSON.parse(textFile(bytes))
  } catch (error) {
    if (error instanceof CookieImportError) throw error
    throw new CookieImportError('source-corrupt')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CookieImportError('source-corrupt')
  const object = value as Record<string, unknown>

  return object.format === CERIN_FORMAT ? cerinCookies(object) : playwrightCookies(object)
}

function booleanFlag(value: string): boolean {
  if (value === 'TRUE') return true
  if (value === 'FALSE') return false

  throw new CookieImportError('source-unsupported')
}

/** Netscape cookies.txt, including #HttpOnly_ lines. Values containing tabs are rejected. */
export function parseNetscapeCookies(bytes: Uint8Array): ParsedCookies {
  const text = textFile(bytes)
  const cookies: BrowserCookieRecord[] = []
  let skipped = 0

  for (const line of text.split(/\r?\n/u)) {
    if (line.trim() === '') continue
    const httpOnly = line.startsWith('#HttpOnly_')
    const content = httpOnly ? line.slice('#HttpOnly_'.length) : line

    if (!httpOnly && content.startsWith('#')) continue
    const fields = content.split('\t')

    if (fields.length !== 7) throw new CookieImportError('source-unsupported')
    const [domain, includeSubdomains, path, secure, expires, name, value] = fields

    if (
      domain.length === 0 ||
      domain.length > MAX_COOKIE_SCOPE_CHARS ||
      path.length > MAX_COOKIE_SCOPE_CHARS ||
      name.length > MAX_COOKIE_NAME_CHARS ||
      Buffer.byteLength(value, 'utf8') > MAX_COOKIE_VALUE_BYTES
    )
      throw new CookieImportError('source-too-large')
    const hasSubdomains = booleanFlag(includeSubdomains)

    if (domain.startsWith('.') && !hasSubdomains) throw new CookieImportError('source-unsupported')
    if (!/^\d+$/u.test(expires)) throw new CookieImportError('source-unsupported')
    const expiration = Number(expires)
    const expirationDate = expiration === 0 ? undefined : expiration > 0 ? expiration : undefined

    if (expirationDate !== undefined && expirationDate <= Date.now() / 1000) {
      skipped += 1
      continue
    }
    cookies.push(
      normalizeCookie({
        name,
        value,
        domain: hasSubdomains ? `.${domain.replace(/^\./u, '')}` : domain,
        path,
        secure: booleanFlag(secure),
        httpOnly,
        expirationDate,
        sameSite: 'unspecified',
      }),
    )
  }
  if (cookies.length > MAX_COOKIE_COUNT) throw new CookieImportError('source-too-large')

  return { cookies, skipped }
}
