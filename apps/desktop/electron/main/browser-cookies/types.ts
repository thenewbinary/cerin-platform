import type { BrowserErrorCode } from '../../../src/api/browser-profiles.ts'

export type BrowserCookieSameSite = 'unspecified' | 'no_restriction' | 'lax' | 'strict'

export type BrowserCookieRecord = {
  name: string
  value: string
  host: string
  hostOnly: boolean
  path: string
  secure: boolean
  httpOnly: boolean
  expirationDate?: number
  sameSite: BrowserCookieSameSite
}

export type ParsedCookies = {
  cookies: BrowserCookieRecord[]
  skipped: number
}

export class CookieImportError extends Error {
  readonly code: BrowserErrorCode

  constructor(code: BrowserErrorCode) {
    super(code)
    this.code = code
  }
}

export const MAX_COOKIE_FILE_BYTES = 16 * 1024 * 1024
export const MAX_COOKIE_COUNT = 5_000
export const MAX_COOKIE_NAME_CHARS = 512
export const MAX_COOKIE_VALUE_BYTES = 64 * 1024
export const MAX_COOKIE_SCOPE_CHARS = 2_048

export function hasAsciiControl(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0)

    if (code <= 0x1f || code === 0x7f) return true
  }

  return false
}

export function cookieUrl(cookie: BrowserCookieRecord): string {
  const url = new URL(`${cookie.secure ? 'https' : 'http'}://${cookie.host}/`)

  url.pathname = cookie.path

  return url.toString()
}

function cookieName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_COOKIE_NAME_CHARS ||
    value.includes(';') ||
    value.includes(',') ||
    value.includes('=') ||
    /\s/u.test(value) ||
    hasAsciiControl(value)
  )
    throw new CookieImportError('source-unsupported')

  return value
}

function cookieValue(value: unknown): string {
  if (typeof value !== 'string') throw new CookieImportError('source-unsupported')
  if (Buffer.byteLength(value, 'utf8') > MAX_COOKIE_VALUE_BYTES)
    throw new CookieImportError('source-too-large')

  return value
}

function cookiePath(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.length > MAX_COOKIE_SCOPE_CHARS ||
    hasAsciiControl(value)
  )
    throw new CookieImportError('source-unsupported')

  return value
}

function cookieDomain(value: unknown): { host: string; hostOnly: boolean } {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_COOKIE_SCOPE_CHARS)
    throw new CookieImportError('source-unsupported')
  const hostOnly = !value.startsWith('.')
  const host = hostOnly ? value : value.slice(1)

  if (host.length === 0 || host.startsWith('.') || host.endsWith('.') || /[\s/:\\?#]/u.test(host))
    throw new CookieImportError('source-unsupported')
  let parsed: URL

  try {
    parsed = new URL(`http://${host}/`)
  } catch {
    throw new CookieImportError('source-unsupported')
  }
  if (parsed.hostname !== host || parsed.pathname !== '/')
    throw new CookieImportError('source-unsupported')

  return { host, hostOnly }
}

export function normalizeCookie(input: {
  name: unknown
  value: unknown
  domain: unknown
  path: unknown
  secure: unknown
  httpOnly: unknown
  expirationDate?: unknown
  sameSite: unknown
}): BrowserCookieRecord {
  const name = cookieName(input.name)
  const value = cookieValue(input.value)
  const scope = cookieDomain(input.domain)
  const path = cookiePath(input.path)

  if (typeof input.secure !== 'boolean' || typeof input.httpOnly !== 'boolean')
    throw new CookieImportError('source-unsupported')
  const sameSite = input.sameSite

  if (
    sameSite !== 'unspecified' &&
    sameSite !== 'no_restriction' &&
    sameSite !== 'lax' &&
    sameSite !== 'strict'
  )
    throw new CookieImportError('source-unsupported')
  if (sameSite === 'no_restriction' && !input.secure)
    throw new CookieImportError('source-unsupported')
  if (name.startsWith('__Secure-') && !input.secure)
    throw new CookieImportError('source-unsupported')
  if (name.startsWith('__Host-') && (!input.secure || !scope.hostOnly || path !== '/'))
    throw new CookieImportError('source-unsupported')

  let expirationDate: number | undefined

  if (input.expirationDate !== undefined) {
    if (
      typeof input.expirationDate !== 'number' ||
      !Number.isFinite(input.expirationDate) ||
      input.expirationDate < 0
    )
      throw new CookieImportError('source-unsupported')
    expirationDate = input.expirationDate
  }

  return {
    name,
    value,
    host: scope.host,
    hostOnly: scope.hostOnly,
    path,
    secure: input.secure,
    httpOnly: input.httpOnly,
    sameSite,
    ...(expirationDate === undefined ? {} : { expirationDate }),
  }
}
