import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseSafariBinaryCookies } from './safari.ts'
import { CookieImportError } from './types.ts'

type FixtureCookie = {
  domain: string
  name: string
  path: string
  value: string
  flags: number
  expires: number
}

function record(cookie: FixtureCookie) {
  const strings = [cookie.domain, cookie.name, cookie.path, cookie.value].map((value) =>
    Buffer.from(`${value}\0`, 'utf8'),
  )
  const headerSize = 56
  const offsets = []
  let next = headerSize

  for (const string of strings) {
    offsets.push(next)
    next += string.length
  }
  const size = next
  const header = Buffer.alloc(headerSize)

  header.writeUInt32LE(size, 0)
  header.writeUInt32LE(cookie.flags, 8)
  for (let index = 0; index < 4; index += 1) header.writeUInt32LE(offsets[index], 16 + index * 4)
  header.writeDoubleLE(cookie.expires, 40)

  return Buffer.concat([header, ...strings])
}

function safari(cookies: FixtureCookie[]) {
  const records = cookies.map(record)
  const pageHeader = Buffer.alloc(8 + cookies.length * 4)

  pageHeader.writeUInt32LE(0x00010000, 0)
  pageHeader.writeUInt32LE(cookies.length, 4)
  let offset = pageHeader.length

  for (let index = 0; index < records.length; index += 1) {
    pageHeader.writeUInt32LE(offset, 8 + index * 4)
    offset += records[index].length
  }
  const page = Buffer.concat([pageHeader, ...records, Buffer.alloc(4)])
  const header = Buffer.alloc(8)

  header.write('cook', 0, 'ascii')
  header.writeUInt32BE(1, 4)
  const sizes = Buffer.alloc(4)

  sizes.writeUInt32BE(page.length, 0)

  return Buffer.concat([header, sizes, page, Buffer.alloc(8)])
}

function safariCurrent(cookies: FixtureCookie[], optional = Buffer.from('bplist00synthetic')) {
  const records = cookies.map(record)
  const pageHeader = Buffer.alloc(8 + cookies.length * 4)

  pageHeader.writeUInt32LE(0x00010000, 0)
  pageHeader.writeUInt32LE(cookies.length, 4)
  let offset = pageHeader.length

  for (let index = 0; index < records.length; index += 1) {
    pageHeader.writeUInt32LE(offset, 8 + index * 4)
    offset += records[index].length
  }
  const page = Buffer.concat([pageHeader, ...records])
  const header = Buffer.alloc(8)

  header.write('cook', 0, 'ascii')
  header.writeUInt32BE(1, 4)
  const size = Buffer.alloc(4)
  const optionalSize = Buffer.alloc(4)
  const trailer = Buffer.alloc(8, 0x5a)

  size.writeUInt32BE(page.length, 0)
  optionalSize.writeUInt32BE(optional.length, 0)

  return Buffer.concat([header, size, page, trailer, optionalSize, optional])
}

function safariPages(counts: number[]) {
  const pages = counts.map((count) => {
    const size = 8 + count * 4
    const page = Buffer.alloc(size)

    page.writeUInt32LE(0x00010000, 0)
    page.writeUInt32LE(count, 4)

    return page
  })
  const header = Buffer.alloc(8 + pages.length * 4)

  header.write('cook', 0, 'ascii')
  header.writeUInt32BE(pages.length, 4)
  pages.forEach((page, index) => header.writeUInt32BE(page.length, 8 + index * 4))

  return Buffer.concat([header, ...pages, Buffer.alloc(8)])
}

function currentOptionalOffset(bytes: Buffer): number {
  const pages = bytes.readUInt32BE(4)
  const pageStart = 8 + pages * 4
  const pageSize = bytes.readUInt32BE(8)

  return pageStart + pageSize + 8
}

test('Safari binarycookies preserves host-only/domain, secure, HttpOnly and expiration', () => {
  const cocoa = (seconds: number) => seconds - 978_307_200
  const bytes = safari([
    {
      domain: 'auth.example.com',
      name: 'host',
      path: '/',
      value: 'one',
      flags: 0x4231,
      expires: cocoa(2_000_000_000),
    },
    {
      domain: '.example.com',
      name: 'domain',
      path: '/app',
      value: 'two',
      flags: 0x4234,
      expires: 0,
    },
  ])
  const parsed = parseSafariBinaryCookies(bytes)

  assert.equal(parsed.cookies.length, 2)
  assert.deepEqual(
    [
      parsed.cookies[0].hostOnly,
      parsed.cookies[0].secure,
      parsed.cookies[0].httpOnly,
      parsed.cookies[0].sameSite,
    ],
    [true, true, false, 'unspecified'],
  )
  assert.equal(parsed.cookies[0].expirationDate, 2_000_000_000)
  assert.deepEqual(
    [parsed.cookies[1].hostOnly, parsed.cookies[1].secure, parsed.cookies[1].httpOnly],
    [false, false, true],
  )
  assert.equal(parsed.cookies[1].expirationDate, undefined)
})

test('current Safari layout accepts a record at page end and opaque bounded bplist metadata', () => {
  const bytes = safariCurrent([
    {
      domain: '127.0.0.1',
      name: 'current',
      path: '/',
      value: 'synthetic',
      flags: 0x4225,
      expires: 2_000_000_000 - 978_307_200,
    },
  ])
  const parsed = parseSafariBinaryCookies(bytes)

  assert.equal(parsed.cookies.length, 1)
  assert.deepEqual(
    [
      parsed.cookies[0].hostOnly,
      parsed.cookies[0].secure,
      parsed.cookies[0].httpOnly,
      parsed.cookies[0].expirationDate,
    ],
    [true, true, true, 2_000_000_000],
  )
})

test('current Safari optional metadata must be exactly bounded and recognizable', () => {
  const base = safariCurrent([
    {
      domain: '127.0.0.1',
      name: 'current',
      path: '/',
      value: 'synthetic',
      flags: 0,
      expires: 0,
    },
  ])
  const optional = currentOptionalOffset(base)
  const truncated = base.subarray(0, -1)
  const oversized = Buffer.from(base)

  oversized.writeUInt32BE(oversized.readUInt32BE(optional) + 1, optional)
  const unknown = Buffer.from(base)

  unknown.write('notplst!', optional + 4, 'ascii')
  for (const bytes of [truncated, oversized, unknown, Buffer.concat([base, Buffer.from([0])])])
    assert.throws(() => parseSafariBinaryCookies(bytes), CookieImportError)
})

test('current Safari record size must end at the page or checked legacy footer', () => {
  const bytes = Buffer.from(
    safariCurrent([
      {
        domain: '127.0.0.1',
        name: 'current',
        path: '/',
        value: 'synthetic',
        flags: 0,
        expires: 0,
      },
    ]),
  )
  const pageStart = 12
  const recordStart = pageStart + bytes.readUInt32LE(pageStart + 8)

  bytes.writeUInt32LE(bytes.readUInt32LE(recordStart) + 1, recordStart)
  assert.throws(() => parseSafariBinaryCookies(bytes), CookieImportError)
})

test('Safari skips an unknown flag record but rejects bad magic, truncation and inconsistent page size', () => {
  const base = {
    domain: 'example.com',
    name: 'x',
    path: '/',
    value: 'y',
    expires: 0,
  }
  const unknownFlags = safari([{ ...base, flags: 0x4222 }])
  const badMagic = safari([{ ...base, flags: 0 }])

  assert.deepEqual(parseSafariBinaryCookies(unknownFlags), { cookies: [], skipped: 1 })

  badMagic.write('bad!', 0, 'ascii')
  for (const bytes of [
    badMagic,
    safari([{ ...base, flags: 0 }]).subarray(0, 25),
    (() => {
      const bytes = Buffer.from(safari([{ ...base, flags: 0 }]))

      bytes.writeUInt32BE(9999, 8)

      return bytes
    })(),
  ])
    assert.throws(() => parseSafariBinaryCookies(bytes), CookieImportError)
})

test('Safari parser rejects overlapping string spans', () => {
  const bytes = Buffer.from(
    safari([
      {
        domain: 'example.com',
        name: 'x',
        path: '/',
        value: 'y',
        flags: 0,
        expires: 0,
      },
    ]),
  )
  const pageStart = 12
  const recordStart = pageStart + 12

  bytes.writeUInt32LE(bytes.readUInt32LE(recordStart + 16), recordStart + 20)
  assert.throws(() => parseSafariBinaryCookies(bytes), CookieImportError)
})

test('Safari rejects more than 5,000 input records across pages before parsing records', () => {
  const bytes = safariPages([2_501, 2_500])

  assert.throws(
    () => parseSafariBinaryCookies(bytes),
    (error: unknown) => error instanceof CookieImportError && error.code === 'source-too-large',
  )
})

test('Safari string terminators are sought only inside the current record', () => {
  const first = {
    domain: '127.0.0.1',
    name: 'first',
    path: '/',
    value: 'synthetic',
    flags: 0x4230,
    expires: 2_000_000_000 - 978_307_200,
  }
  const bytes = Buffer.from(
    safariCurrent([first, { ...first, name: 'second', value: 'later-record-has-terminators' }]),
  )
  const pageStart = 12
  const recordStart = pageStart + bytes.readUInt32LE(pageStart + 8)
  let next = recordStart + 56

  for (const value of [first.domain, first.name, first.path, first.value]) {
    const length = Buffer.byteLength(value)

    bytes[next + length] = 0x58
    next += length + 1
  }

  const originalIndex = Buffer.prototype.indexOf
  const scanLengths: number[] = []
  const patched = function (
    this: Buffer,
    value: string | number | Uint8Array,
    offset?: number,
    encoding?: BufferEncoding,
  ) {
    scanLengths.push(this.length)

    return originalIndex.call(this, value, offset, encoding)
  } as typeof Buffer.prototype.indexOf

  Buffer.prototype.indexOf = patched
  try {
    assert.throws(
      () => parseSafariBinaryCookies(bytes),
      (error: unknown) => error instanceof CookieImportError && error.code === 'source-corrupt',
    )
  } finally {
    Buffer.prototype.indexOf = originalIndex
  }

  assert.ok(scanLengths.length > 0)
  assert.ok(scanLengths.every((length) => length < bytes.length))
})

test('Safari native matrix preserves ordinary attributes and skips partition plus unsafe None', () => {
  const expires = 2_000_000_000 - 978_307_200
  const cookie = (name: string, domain: string, flags: number): FixtureCookie => ({
    domain,
    name,
    path: '/',
    value: 'synthetic',
    flags,
    expires,
  })
  const parsed = parseSafariBinaryCookies(
    safariCurrent([
      cookie('partitioned_localhost', 'localhost', 0x6c21),
      cookie('dom_default', '127.0.0.1', 0x4270),
      cookie('dom_strict', '127.0.0.1', 0x4278),
      cookie('server_default', '127.0.0.1', 0x4230),
      cookie('server_httponly', '127.0.0.1', 0x4234),
      cookie('server_lax', '127.0.0.1', 0x4228),
      cookie('server_strict', '127.0.0.1', 0x4238),
      cookie('server_none_insecure', '127.0.0.1', 0x4220),
      cookie('server_none_secure', '127.0.0.1', 0x4221),
      cookie('server_secure', '127.0.0.1', 0x4231),
      cookie('partitioned_loopback', '127.0.0.1', 0x6c21),
    ]),
  )

  assert.equal(parsed.skipped, 3)
  assert.deepEqual(
    parsed.cookies.map(({ name, secure, httpOnly, sameSite }) => ({
      name,
      secure,
      httpOnly,
      sameSite,
    })),
    [
      { name: 'dom_default', secure: false, httpOnly: false, sameSite: 'unspecified' },
      { name: 'dom_strict', secure: false, httpOnly: false, sameSite: 'strict' },
      { name: 'server_default', secure: false, httpOnly: false, sameSite: 'unspecified' },
      { name: 'server_httponly', secure: false, httpOnly: true, sameSite: 'unspecified' },
      { name: 'server_lax', secure: false, httpOnly: false, sameSite: 'lax' },
      { name: 'server_strict', secure: false, httpOnly: false, sameSite: 'strict' },
      { name: 'server_none_secure', secure: true, httpOnly: false, sameSite: 'no_restriction' },
      { name: 'server_secure', secure: true, httpOnly: false, sameSite: 'unspecified' },
    ],
  )
})

test('the observed original 0x422c cookie is ordinary Lax HttpOnly', () => {
  const parsed = parseSafariBinaryCookies(
    safariCurrent([
      {
        domain: '127.0.0.1',
        name: 'original_shape',
        path: '/',
        value: 'synthetic',
        flags: 0x422c,
        expires: 2_000_000_000 - 978_307_200,
      },
    ]),
  )

  assert.equal(parsed.skipped, 0)
  assert.deepEqual(
    parsed.cookies.map(({ secure, httpOnly, sameSite }) => ({ secure, httpOnly, sameSite })),
    [{ secure: false, httpOnly: true, sameSite: 'lax' }],
  )
})
