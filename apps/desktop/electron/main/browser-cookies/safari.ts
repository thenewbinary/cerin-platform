import {
  CookieImportError,
  MAX_COOKIE_COUNT,
  MAX_COOKIE_FILE_BYTES,
  normalizeCookie,
} from './types.ts'

import type { BrowserCookieRecord, ParsedCookies } from './types.ts'

const PAGE_MAGIC = Buffer.from([0, 0, 1, 0])
const COCOA_EPOCH_SECONDS = 978_307_200
const MAX_PAGES = 1_024
const BPLIST_MAGIC = Buffer.from('bplist00', 'ascii')
const FLAG_SECURE = 0x1
const FLAG_HTTP_ONLY = 0x4
const SAME_SITE_MASK = 0x18
const FLAG_FROM_JAVASCRIPT = 0x40
const FLAG_PARTITIONED = 0x2800
const SERIALIZED_COOKIE_FLAGS = 0x4220
const ATTRIBUTE_FLAGS = FLAG_SECURE | FLAG_HTTP_ONLY | SAME_SITE_MASK | FLAG_FROM_JAVASCRIPT
const SUPPORTED_FLAGS = ATTRIBUTE_FLAGS | FLAG_PARTITIONED

type CookieFlags = {
  secure: boolean
  httpOnly: boolean
  sameSite: BrowserCookieRecord['sameSite']
}

function cookieFlags(flags: number): CookieFlags | null {
  const partition = flags & FLAG_PARTITIONED

  if (partition !== 0) return null
  if ((flags & ~SUPPORTED_FLAGS) !== SERIALIZED_COOKIE_FLAGS) return null
  const secure = (flags & FLAG_SECURE) !== 0
  const sameSiteBits = flags & SAME_SITE_MASK

  if (sameSiteBits === 0 && !secure) return null

  return {
    secure,
    httpOnly: (flags & FLAG_HTTP_ONLY) !== 0,
    sameSite:
      sameSiteBits === 0
        ? 'no_restriction'
        : sameSiteBits === 0x8
          ? 'lax'
          : sameSiteBits === 0x10
            ? 'unspecified'
            : 'strict',
  }
}

function text(buffer: Buffer, start: number, end: number): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(start, end))
  } catch {
    throw new CookieImportError('source-corrupt')
  }
}

function cString(buffer: Buffer, start: number, end: number): { value: string; finish: number } {
  if (start < 0 || start >= end || end > buffer.length)
    throw new CookieImportError('source-corrupt')
  const relative = buffer.subarray(start, end).indexOf(0)

  if (relative < 0) throw new CookieImportError('source-corrupt')
  const terminator = start + relative

  return { value: text(buffer, start, terminator), finish: terminator + 1 }
}

/** Reads Safari's user-selected Cookies.binarycookies format with bounded offsets. */
export function parseSafariBinaryCookies(bytes: Uint8Array): ParsedCookies {
  if (bytes.byteLength > MAX_COOKIE_FILE_BYTES) throw new CookieImportError('source-too-large')
  if (bytes.byteLength < 20) throw new CookieImportError('source-corrupt')
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (!buffer.subarray(0, 4).equals(Buffer.from('cook')))
    throw new CookieImportError('source-unsupported')
  const pageCount = buffer.readUInt32BE(4)

  if (pageCount === 0 || pageCount > MAX_PAGES) throw new CookieImportError('source-corrupt')
  const headerSize = 8 + pageCount * 4

  if (headerSize + 8 > buffer.length) throw new CookieImportError('source-corrupt')
  const sizes: number[] = []
  let totalPages = 0

  for (let index = 0; index < pageCount; index += 1) {
    const size = buffer.readUInt32BE(8 + index * 4)

    if (size < 16 || size > buffer.length - headerSize - 8)
      throw new CookieImportError('source-corrupt')
    sizes.push(size)
    totalPages += size
  }
  const pagesEnd = headerSize + totalPages

  if (pagesEnd + 8 > buffer.length) throw new CookieImportError('source-corrupt')
  const optionalStart = pagesEnd + 8

  if (optionalStart !== buffer.length) {
    if (buffer.length - optionalStart < 4) throw new CookieImportError('source-unsupported')
    const optionalSize = buffer.readUInt32BE(optionalStart)

    if (
      optionalSize < BPLIST_MAGIC.length ||
      optionalStart + 4 + optionalSize !== buffer.length ||
      !buffer
        .subarray(optionalStart + 4, optionalStart + 4 + BPLIST_MAGIC.length)
        .equals(BPLIST_MAGIC)
    )
      throw new CookieImportError('source-unsupported')
  }

  let pageStart = headerSize
  let totalRecords = 0

  for (const pageSize of sizes) {
    const pageEnd = pageStart + pageSize

    if (
      pageEnd > buffer.length - 8 ||
      !buffer.subarray(pageStart, pageStart + 4).equals(PAGE_MAGIC)
    )
      throw new CookieImportError('source-corrupt')
    const count = buffer.readUInt32LE(pageStart + 4)
    const recordsStart = 8 + count * 4

    if (recordsStart > pageSize) throw new CookieImportError('source-corrupt')
    totalRecords += count
    if (totalRecords > MAX_COOKIE_COUNT) throw new CookieImportError('source-too-large')
    pageStart = pageEnd
  }

  const cookies: BrowserCookieRecord[] = []
  let skipped = 0

  pageStart = headerSize

  for (const pageSize of sizes) {
    const pageEnd = pageStart + pageSize

    if (
      pageEnd > buffer.length - 8 ||
      !buffer.subarray(pageStart, pageStart + 4).equals(PAGE_MAGIC)
    )
      throw new CookieImportError('source-corrupt')
    const count = buffer.readUInt32LE(pageStart + 4)
    const recordsStart = 8 + count * 4

    if (recordsStart > pageSize) throw new CookieImportError('source-corrupt')
    const offsets: number[] = []

    for (let index = 0; index < count; index += 1) {
      const offset = buffer.readUInt32LE(pageStart + 8 + index * 4)

      if (offset < recordsStart || offset >= pageSize) throw new CookieImportError('source-corrupt')
      if (offsets.length > 0 && offset <= offsets[offsets.length - 1])
        throw new CookieImportError('source-corrupt')
      offsets.push(offset)
    }

    for (let index = 0; index < offsets.length; index += 1) {
      const start = pageStart + offsets[index]
      const size = buffer.readUInt32LE(start)
      const end = start + size

      if (size < 56 || end > pageEnd) throw new CookieImportError('source-corrupt')
      if (index + 1 < offsets.length && end !== pageStart + offsets[index + 1])
        throw new CookieImportError('source-corrupt')
      if (index + 1 === offsets.length) {
        const legacyFooter = pageEnd - end === 4 && buffer.readUInt32LE(end) === 0

        if (end !== pageEnd && !legacyFooter) throw new CookieImportError('source-corrupt')
      }
      const flags = buffer.readUInt32LE(start + 8)
      const domainOffset = buffer.readUInt32LE(start + 16)
      const nameOffset = buffer.readUInt32LE(start + 20)
      const pathOffset = buffer.readUInt32LE(start + 24)
      const valueOffset = buffer.readUInt32LE(start + 28)
      const values = [
        cString(buffer, start + domainOffset, end),
        cString(buffer, start + nameOffset, end),
        cString(buffer, start + pathOffset, end),
        cString(buffer, start + valueOffset, end),
      ]
      const parts = values
        .map((value, part) => ({
          offset: [domainOffset, nameOffset, pathOffset, valueOffset][part],
          finish: value.finish - start,
        }))
        .sort((left, right) => left.offset - right.offset)

      for (let part = 1; part < parts.length; part += 1)
        if (parts[part - 1].finish > parts[part].offset)
          throw new CookieImportError('source-corrupt')
      if (domainOffset < 56 || nameOffset < 56 || pathOffset < 56 || valueOffset < 56)
        throw new CookieImportError('source-unsupported')
      const decoded = cookieFlags(flags)

      if (!decoded) {
        skipped += 1
        continue
      }
      const expires = buffer.readDoubleLE(start + 40)

      if (!Number.isFinite(expires) || expires < 0) throw new CookieImportError('source-corrupt')
      const expirationDate = expires === 0 ? undefined : Math.floor(expires + COCOA_EPOCH_SECONDS)

      if (expirationDate !== undefined && expirationDate <= Date.now() / 1000) {
        skipped += 1
        continue
      }
      cookies.push(
        normalizeCookie({
          name: values[1].value,
          value: values[3].value,
          domain: values[0].value,
          path: values[2].value,
          secure: decoded.secure,
          httpOnly: decoded.httpOnly,
          expirationDate,
          sameSite: decoded.sameSite,
        }),
      )
    }
    pageStart = pageEnd
  }

  return { cookies, skipped }
}
