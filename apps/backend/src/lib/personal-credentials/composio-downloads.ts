import { randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { Collection } from 'mongodb'

const HANDLE_TTL_MS = 15 * 60_000
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024
const DOWNLOAD_TIMEOUT_MS = 60_000

const ALLOWED_STORAGE_HOSTS = [
  /^(?:[a-z0-9-]+\.)+r2\.cloudflarestorage\.com$/u,
  /^(?:[a-z0-9-]+\.)+s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/u,
]

export type ComposioAttachmentHandleRecord = {
  _id: string
  teamId: string
  ownerUserId: string
  sessionId?: string
  provider: string
  connectionId: string
  tool: string
  url: string
  fileName: string
  mimeType: string
  createdAt: Date
  expiresAt: Date
}

export type ComposioDownloadReceipt = {
  handleId: string
  path: string
  fileName: string
  mimeType: string
  expiresAt: string
}

export type ComposioAttachmentHandleStore = {
  insertOne(doc: ComposioAttachmentHandleRecord): Promise<unknown>
  findOne(filter: { _id: string }): Promise<ComposioAttachmentHandleRecord | null>
}

export const composioAttachmentHandles = (): Collection<ComposioAttachmentHandleRecord> =>
  db().collection<ComposioAttachmentHandleRecord>('composio_attachment_handles')

export function isAllowedComposioStorageUrl(rawUrl: string): URL | null {
  let parsed: URL

  try {
    parsed = new URL(rawUrl)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  if (parsed.port && parsed.port !== '443') return null
  const host = parsed.hostname.toLowerCase()

  if (!ALLOWED_STORAGE_HOSTS.some((re) => re.test(host))) return null

  return parsed
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)

  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  const a = parts[0] ?? 0
  const b = parts[1] ?? 0

  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  )
}

export function isPrivateOrReservedIp(address: string): boolean {
  const normalized = address.trim().toLowerCase()
  const version = isIP(normalized)

  if (version === 4) return isPrivateIpv4(normalized)
  if (version !== 6) return true
  if (normalized === '::' || normalized === '::1') return true
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length)

    return isIP(mapped) === 4 ? isPrivateIpv4(mapped) : true
  }
  const firstHextet = Number.parseInt(normalized.split(':')[0] || '0', 16)

  // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast
  if ((firstHextet & 0xfe00) === 0xfc00) return true
  if ((firstHextet & 0xffc0) === 0xfe80) return true
  if ((firstHextet & 0xff00) === 0xff00) return true

  return false
}

export type AttachmentCandidate = {
  url: string
  fileName: string
  mimeType: string
}

export function extractComposioAttachment(result: unknown): AttachmentCandidate | null {
  if (!result || typeof result !== 'object') return null
  const rec = result as Record<string, unknown>

  if (rec.successful !== true) return null
  const data = rec.data && typeof rec.data === 'object' ? (rec.data as Record<string, unknown>) : null

  if (!data) return null
  const file = data.file && typeof data.file === 'object' ? (data.file as Record<string, unknown>) : null
  const rawUrl =
    (typeof file?.s3url === 'string' && file.s3url) ||
    (typeof data.s3url === 'string' && data.s3url) ||
    ''

  if (!rawUrl || !isAllowedComposioStorageUrl(rawUrl)) return null
  const fileName =
    (typeof file?.name === 'string' && file.name.trim()) ||
    (typeof data.file_name === 'string' && data.file_name.trim()) ||
    'attachment.bin'
  const mimeType =
    (typeof file?.mimetype === 'string' && file.mimetype.trim()) ||
    (typeof data.mimetype === 'string' && data.mimetype.trim()) ||
    'application/octet-stream'

  return {
    url: rawUrl,
    fileName: fileName.replaceAll(/[\r\n"/\\]/gu, '_').slice(0, 180),
    mimeType: mimeType.replaceAll(/[\r\n;]/gu, '').slice(0, 120),
  }
}

export async function mintComposioAttachmentHandle(
  input: {
    teamId: string
    ownerUserId: string
    sessionId?: string
    provider: string
    connectionId: string
    tool: string
    result: unknown
  },
  deps: { store?: () => ComposioAttachmentHandleStore; now?: () => number } = {},
): Promise<ComposioDownloadReceipt | null> {
  const candidate = extractComposioAttachment(input.result)

  if (!candidate) return null
  const nowMs = (deps.now ?? Date.now)()
  const handleId = randomBytes(24).toString('base64url')
  const expiresAt = new Date(nowMs + HANDLE_TTL_MS)
  const store = deps.store ? deps.store() : composioAttachmentHandles()

  await store.insertOne({
    _id: handleId,
    teamId: input.teamId,
    ownerUserId: input.ownerUserId,
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    provider: input.provider,
    connectionId: input.connectionId,
    tool: input.tool,
    url: candidate.url,
    fileName: candidate.fileName,
    mimeType: candidate.mimeType,
    createdAt: new Date(nowMs),
    expiresAt,
  })

  return {
    handleId,
    path: `/teams/${encodeURIComponent(input.teamId)}/composio/downloads/${encodeURIComponent(handleId)}`,
    fileName: candidate.fileName,
    mimeType: candidate.mimeType,
    expiresAt: expiresAt.toISOString(),
  }
}

async function readStreamWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length') ?? '')

  if (Number.isFinite(declared) && declared > maxBytes) {
    void response.body?.cancel().catch(() => null)
    throw new AppError(413, 'attachment_too_large', 'Attachment exceeds the 25 MB download limit.')
  }
  const reader = response.body?.getReader()

  if (!reader) {
    const buf = Buffer.from(await response.arrayBuffer())

    if (buf.byteLength > maxBytes) {
      throw new AppError(413, 'attachment_too_large', 'Attachment exceeds the 25 MB download limit.')
    }

    return buf
  }
  const chunks: Buffer[] = []
  let total = 0

  try {
    for (;;) {
      const next = (await reader.read()) as { done?: boolean; value?: unknown }

      if (next.done) break
      if (!(next.value instanceof Uint8Array)) continue
      total += next.value.byteLength
      if (total > maxBytes) {
        throw new AppError(413, 'attachment_too_large', 'Attachment exceeds the 25 MB download limit.')
      }
      chunks.push(Buffer.from(next.value))
    }
  } finally {
    void reader.cancel().catch(() => null)
  }

  return Buffer.concat(chunks)
}

export async function redeemComposioAttachmentHandle(
  input: {
    handleId: string
    teamId: string
    ownerUserId: string
    sessionId?: string
    verifyAccess: (provider: string, connectionId: string) => Promise<void>
  },
  deps: {
    store?: () => ComposioAttachmentHandleStore
    resolveHost?: (hostname: string) => Promise<{ address: string }[]>
    fetchFn?: typeof fetch
    now?: () => number
    maxBytes?: number
    timeoutMs?: number
  } = {},
): Promise<{ body: Buffer; fileName: string; mimeType: string }> {
  const store = deps.store ? deps.store() : composioAttachmentHandles()
  const handle = await store.findOne({ _id: input.handleId })
  const nowMs = (deps.now ?? Date.now)()

  if (
    !handle ||
    handle.expiresAt.getTime() <= nowMs ||
    handle.teamId !== input.teamId ||
    handle.ownerUserId !== input.ownerUserId ||
    (handle.sessionId && input.sessionId && handle.sessionId !== input.sessionId)
  ) {
    throw new AppError(404, 'attachment_not_found', 'Attachment download handle is missing or expired.')
  }
  await input.verifyAccess(handle.provider, handle.connectionId)
  const parsed = isAllowedComposioStorageUrl(handle.url)

  if (!parsed) throw new AppError(400, 'invalid_attachment_url', 'Attachment host is not permitted.')
  const addresses = await (deps.resolveHost ?? ((host: string) => lookup(host, { all: true })))(
    parsed.hostname,
  ).catch(() => [])

  if (addresses.length === 0 || addresses.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new AppError(403, 'attachment_host_blocked', 'Attachment destination address is not allowed.')
  }
  const fetchFn = deps.fetchFn ?? fetch

  try {
    const response = await fetchFn(parsed.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(deps.timeoutMs ?? DOWNLOAD_TIMEOUT_MS),
    })

    if (!response.ok) {
      throw new AppError(
        502,
        'attachment_download_failed',
        `Attachment download failed with HTTP ${String(response.status)}.`,
      )
    }
    const body = await readStreamWithLimit(response, deps.maxBytes ?? MAX_DOWNLOAD_BYTES)

    return { body, fileName: handle.fileName, mimeType: handle.mimeType }
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError(502, 'attachment_download_failed', 'Could not download attachment from storage.')
  }
}
