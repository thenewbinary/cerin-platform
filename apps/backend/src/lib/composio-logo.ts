import { getComposioToolkitLogoUrl, safeComposioLogoUrl } from '@/lib/composio-catalog'
import { isToolkitSlug } from '@/models'

export type CachedConnectorLogo = {
  bytes: Uint8Array
  contentType: string
}

type CacheEntry = {
  value: CachedConnectorLogo | null
  expiresAt: number
}

const HIT_TTL_MS = 60 * 60 * 1000
const MISS_TTL_MS = 5 * 60 * 1000
const MAX_CACHE_ENTRIES = 500
const MAX_LOGO_BYTES = 256 * 1024
const FETCH_TIMEOUT_MS = 8_000
const MAX_REDIRECTS = 2

const ALLOWED_IMAGE_TYPES = new Set([
  'image/svg+xml',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
])

const MAGIC_PREFIXES: readonly {
  type: string
  prefix: readonly number[]
  extraOffset?: number
  extra?: readonly number[]
}[] = [
  { type: 'image/png', prefix: [0x89, 0x50, 0x4e, 0x47] },
  { type: 'image/jpeg', prefix: [0xff, 0xd8, 0xff] },
  {
    type: 'image/webp',
    prefix: [0x52, 0x49, 0x46, 0x46],
    extraOffset: 8,
    extra: [0x57, 0x45, 0x42, 0x50],
  },
  { type: 'image/gif', prefix: [0x47, 0x49, 0x46, 0x38] },
  { type: 'image/x-icon', prefix: [0x00, 0x00, 0x01, 0x00] },
]

const logoCache = new Map<string, CacheEntry>()
const logoLoading = new Map<string, Promise<CachedConnectorLogo | null>>()

function cacheSet(key: string, entry: CacheEntry): void {
  if (logoCache.has(key)) logoCache.delete(key)
  logoCache.set(key, entry)
  while (logoCache.size > MAX_CACHE_ENTRIES) {
    const oldest = logoCache.keys().next().value

    if (oldest === undefined) break
    logoCache.delete(oldest)
  }
}

function hasBytesAt(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (bytes.length < offset + expected.length) return false

  return expected.every((byte, idx) => bytes[offset + idx] === byte)
}

function sniffImageType(bytes: Uint8Array): string | null {
  for (const sig of MAGIC_PREFIXES) {
    if (
      hasBytesAt(bytes, 0, sig.prefix) &&
      (!sig.extra || hasBytesAt(bytes, sig.extraOffset ?? 0, sig.extra))
    ) {
      return sig.type
    }
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart()

  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return 'image/svg+xml'
  }

  return null
}

function normalizeImageType(rawHeader: string | null, bytes: Uint8Array): string | null {
  const mime = (rawHeader ?? '').split(';')[0]?.trim().toLowerCase() ?? ''

  if (ALLOWED_IMAGE_TYPES.has(mime)) return mime
  if (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream') {
    return sniffImageType(bytes)
  }

  return null
}

async function readBoundedBytes(response: Response): Promise<Uint8Array | null> {
  const declaredLength = Number(response.headers.get('content-length') ?? '')

  if (Number.isFinite(declaredLength) && declaredLength > MAX_LOGO_BYTES) return null
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer())

    return buffer.byteLength > 0 && buffer.byteLength <= MAX_LOGO_BYTES ? buffer : null
  }
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    let finished = false

    while (!finished) {
      const next = await reader.read()

      finished = next.done
      if (finished || next.value === undefined) break
      const chunk = next.value instanceof Uint8Array ? next.value : new Uint8Array(next.value)

      total += chunk.byteLength
      if (total > MAX_LOGO_BYTES) {
        await reader.cancel()

        return null
      }
      chunks.push(chunk)
    }
  } catch {
    return null
  }
  if (total === 0) return null
  const out = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }

  return out
}

async function fetchValidatedLogo(initialUrl: string): Promise<CachedConnectorLogo | null> {
  let currentUrl: string | null = safeComposioLogoUrl(initialUrl)

  for (let hop = 0; hop <= MAX_REDIRECTS && currentUrl; hop++) {
    let response: Response

    try {
      response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { accept: 'image/svg+xml,image/png,image/webp,image/jpeg,image/*;q=0.8' },
      })
    } catch {
      return null
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')

      if (!location || hop === MAX_REDIRECTS) return null
      try {
        currentUrl = safeComposioLogoUrl(new URL(location, currentUrl).href)
      } catch {
        return null
      }
      continue
    }
    if (!response.ok) return null
    const bytes = await readBoundedBytes(response)

    if (!bytes) return null
    const contentType = normalizeImageType(response.headers.get('content-type'), bytes)

    if (!contentType) return null

    return { bytes, contentType }
  }

  return null
}

export async function readComposioToolkitLogo(
  toolkit: string,
): Promise<CachedConnectorLogo | null> {
  if (!isToolkitSlug(toolkit)) return null
  const now = Date.now()
  const cached = logoCache.get(toolkit)

  if (cached && cached.expiresAt > now) return cached.value
  const inflight = logoLoading.get(toolkit)

  if (inflight) return inflight

  const promise = (async () => {
    const sourceUrl = await getComposioToolkitLogoUrl(toolkit).catch(() => null)
    const logo = sourceUrl ? await fetchValidatedLogo(sourceUrl) : null

    cacheSet(toolkit, { value: logo, expiresAt: Date.now() + (logo ? HIT_TTL_MS : MISS_TTL_MS) })

    return logo
  })().finally(() => {
    logoLoading.delete(toolkit)
  })

  logoLoading.set(toolkit, promise)

  return promise
}

export function resetComposioLogoCacheForTests(): void {
  logoCache.clear()
  logoLoading.clear()
}
