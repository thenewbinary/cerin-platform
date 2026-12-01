import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseCookieJson, parseNetscapeCookies } from './file.ts'
import { CookieImportError } from './types.ts'

const future = 2_000_000_000
const encode = (value: string) => new TextEncoder().encode(value)

test('Cerin JSON preserves host-only, domain, security, expiry, and SameSite exactly', () => {
  const parsed = parseCookieJson(
    encode(
      JSON.stringify({
        format: 'cerin-browser-cookies',
        version: 1,
        cookies: [
          {
            name: 'host',
            value: 'one',
            domain: 'auth.example.com',
            path: '/',
            secure: true,
            httpOnly: true,
            expirationDate: future,
            sameSite: 'strict',
          },
          {
            name: 'domain',
            value: 'two',
            domain: '.example.com',
            path: '/app',
            secure: true,
            httpOnly: false,
            sameSite: 'no_restriction',
          },
        ],
      }),
    ),
  )

  assert.equal(parsed.cookies[0].hostOnly, true)
  assert.equal(parsed.cookies[0].host, 'auth.example.com')
  assert.equal(parsed.cookies[0].sameSite, 'strict')
  assert.equal(parsed.cookies[1].hostOnly, false)
  assert.equal(parsed.cookies[1].host, 'example.com')
  assert.equal(parsed.cookies[1].sameSite, 'no_restriction')
  assert.equal(parsed.cookies[1].expirationDate, undefined)
})

test('Playwright storage-state cookies import only the documented cookie subset', () => {
  const parsed = parseCookieJson(
    encode(
      JSON.stringify({
        cookies: [
          {
            name: 'state',
            value: 'value',
            domain: 'example.com',
            path: '/',
            expires: -1,
            httpOnly: false,
            secure: false,
            sameSite: 'Lax',
          },
        ],
        origins: [
          { origin: 'https://example.com', localStorage: [{ name: 'ignored', value: 'x' }] },
        ],
      }),
    ),
  )

  assert.equal(parsed.cookies.length, 1)
  assert.equal(parsed.cookies[0].hostOnly, true)
  assert.equal(parsed.cookies[0].expirationDate, undefined)
  assert.equal(parsed.cookies[0].sameSite, 'lax')
})

test('Netscape cookies use include-subdomains and #HttpOnly_ without broadening host-only', () => {
  const parsed = parseNetscapeCookies(
    encode(
      [
        `auth.example.com\tFALSE\t/\tTRUE\t${future}\thost\tone`,
        `#HttpOnly_example.com\tTRUE\t/app\tTRUE\t${future}\tdomain\ttwo`,
        '# comment',
      ].join('\n'),
    ),
  )

  assert.equal(parsed.cookies[0].hostOnly, true)
  assert.equal(parsed.cookies[0].httpOnly, false)
  assert.equal(parsed.cookies[1].hostOnly, false)
  assert.equal(parsed.cookies[1].httpOnly, true)
  assert.equal(parsed.cookies[1].secure, true)
})

test('expired file cookies are skipped and malformed rows reject before mutation', () => {
  const parsed = parseCookieJson(
    encode(
      JSON.stringify({
        format: 'cerin-browser-cookies',
        version: 1,
        cookies: [
          {
            name: 'expired',
            value: 'gone',
            domain: 'example.com',
            path: '/',
            secure: false,
            httpOnly: false,
            expirationDate: 1,
            sameSite: 'unspecified',
          },
        ],
      }),
    ),
  )

  assert.equal(parsed.cookies.length, 0)

  for (const bytes of [
    encode('{"cookies":"no"}'),
    encode('{"format":"cerin-browser-cookies","version":2,"cookies":[]}'),
    encode('{"cookies":[],"partitionKey":"https://a.test"}'),
    encode(
      '{"format":"cerin-browser-cookies","version":1,"cookies":[{"name":"x","value":"v","domain":"a.test","path":"/","secure":true,"httpOnly":false,"sameSite":"strict","partitionKey":"x"}]}',
    ),
    new TextEncoder().encode('\u00ff'),
  ])
    assert.throws(() => parseCookieJson(bytes), CookieImportError)
})

test('secure prefixes and SameSite=None cannot be weakened', () => {
  for (const cookie of [
    {
      name: '__Secure-token',
      value: 'x',
      domain: 'example.com',
      path: '/',
      secure: false,
      httpOnly: true,
      sameSite: 'unspecified',
    },
    {
      name: '__Host-token',
      value: 'x',
      domain: '.example.com',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'unspecified',
    },
    {
      name: 'cross',
      value: 'x',
      domain: 'example.com',
      path: '/',
      secure: false,
      httpOnly: true,
      sameSite: 'no_restriction',
    },
  ])
    assert.throws(
      () =>
        parseCookieJson(
          encode(
            JSON.stringify({
              format: 'cerin-browser-cookies',
              version: 1,
              cookies: [cookie],
            }),
          ),
        ),
      CookieImportError,
    )
})
