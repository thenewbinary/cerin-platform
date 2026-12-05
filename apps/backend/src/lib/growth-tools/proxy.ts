import {
  beginExternalUsageAttempt,
  settleExternalUsageAttempt,
} from '@/lib/billing/external-usage'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import type { ExternalUsageDeps, ExternalUsageProvider } from '@/lib/billing/external-usage'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export const REQUEST_TIMEOUT_MS = 25_000
export const PROXY_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

const SAFE_PROXY_SUBPATH = /^[a-z0-9][a-z0-9/._-]*$/iu
const MAX_ERROR_BYTES = 16_384

export async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader()

  if (!reader) return (await response.text().catch(() => '')).slice(0, maxBytes)
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (total < maxBytes) {
      const next = (await reader.read()) as { done?: boolean; value?: unknown }

      if (next.done || !(next.value instanceof Uint8Array)) break
      const remaining = maxBytes - total
      const slice =
        next.value.byteLength > remaining ? next.value.subarray(0, remaining) : next.value

      chunks.push(slice)
      total += slice.byteLength
    }
  } finally {
    void reader.cancel().catch(() => null)
  }

  return new TextDecoder().decode(Buffer.concat(chunks))
}

export async function parseUpstreamJson(response: Response): Promise<unknown> {
  const text = await readBoundedText(response, MAX_ERROR_BYTES).catch(() => '')

  try {
    return text ? (JSON.parse(text) as unknown) : {}
  } catch {
    return { raw: text.slice(0, 1000) }
  }
}

export function upstreamErrorSummary(payload: unknown): string {
  if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>
    const msg = rec.message ?? rec.error ?? rec.detail ?? rec.raw

    if (typeof msg === 'string' && msg.trim()) return `: ${msg.trim().slice(0, 350)}`
    if (msg && typeof msg === 'object' && 'message' in msg) {
      const nested = (msg as { message?: unknown }).message

      if (typeof nested === 'string' && nested.trim()) return `: ${nested.trim().slice(0, 350)}`
    }
  }

  return ''
}

export function mapProxyErrorStatus(status: number): 400 | 404 | 409 | 422 | 429 | 502 {
  if (status === 400) return 400
  if (status === 404) return 404
  if (status === 409) return 409
  if (status === 422) return 422
  if (status === 429) return 429

  return 502
}

export type RailProxyPrefix = '/treg/' | '/opencommerce/' | '/phonic/' | '/social-intel/'

export function resolveProxyUrl(baseUrl: string, reqUrl: string, prefix: RailProxyPrefix): string {
  const parsedReq = new URL(reqUrl)
  const markerIdx = parsedReq.pathname.indexOf(prefix)
  const rawSubpath = markerIdx >= 0 ? parsedReq.pathname.slice(markerIdx + prefix.length) : ''
  const cleanSubpath = rawSubpath.replace(/^\/+/u, '')
  let decodedSubpath: string

  try {
    decodedSubpath = decodeURIComponent(cleanSubpath)
  } catch {
    throw new AppError(400, 'invalid_path', 'Invalid percent-encoding in API path.')
  }

  if (
    !cleanSubpath ||
    cleanSubpath.includes('..') ||
    decodedSubpath.includes('..') ||
    decodedSubpath.includes('%') ||
    decodedSubpath.includes('\\') ||
    cleanSubpath.includes('//') ||
    decodedSubpath.includes('//') ||
    !SAFE_PROXY_SUBPATH.test(decodedSubpath)
  ) {
    throw new AppError(400, 'invalid_path', 'Provide a valid relative API path.')
  }

  const baseOrigin = new URL(baseUrl).origin
  const upstreamUrl = new URL(`${baseUrl}/${cleanSubpath}`)

  if (upstreamUrl.origin !== baseOrigin) {
    throw new AppError(400, 'invalid_path', 'Invalid proxy target path.')
  }
  for (const [key, value] of parsedReq.searchParams.entries()) {
    upstreamUrl.searchParams.append(key, value)
  }

  return upstreamUrl.toString()
}

const PASSTHROUGH_HEADERS = [
  'content-type',
  'content-range',
  'x-treg-call-id',
  'x-treg-cost-usd',
  'x-treg-error',
  'x-treg-served-via',
] as const

function buildPassThroughResponse(response: Response, payloadBytes: ArrayBuffer): Response {
  const headers = new Headers()

  for (const name of PASSTHROUGH_HEADERS) {
    const value = response.headers.get(name)

    if (value) headers.set(name, value)
  }
  if (response.status === 204 || response.status === 205 || response.status === 304) {
    return new Response(null, { status: response.status, headers })
  }

  return new Response(payloadBytes, { status: response.status, headers })
}

type ProxyAuthMode = 'both' | 'bearer' | 'api-key' | 'treg'

function buildProxyAuthHeaders(authMode: ProxyAuthMode, apiKey: string): Record<string, string> {
  if (authMode === 'treg') return { 'x-treg-token': apiKey }
  if (authMode === 'api-key') return { 'x-api-key': apiKey }
  if (authMode === 'bearer') return { authorization: `Bearer ${apiKey}` }

  return { authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey }
}

export type RailProxyMetering = {
  provider: ExternalUsageProvider
  estimateUpstreamUsd: (subpath: string, method: string) => number
  resolveUpstreamUsd?: (subpath: string, method: string, response: Response) => number
  extractCallId?: (response: Response) => string | null
  usageDeps?: ExternalUsageDeps
}

export async function forwardRailProxy(
  c: Context<{ Variables: TeamAuthVariables }>,
  opts: {
    railName: string
    errorPrefix: string
    prefix: RailProxyPrefix
    authMode?: ProxyAuthMode
    cfg: { apiKey: string; apiUrl: string } | null
    fetchFn: typeof fetch
    metering?: RailProxyMetering
  },
) {
  if (!opts.cfg) {
    throw new AppError(
      503,
      `${opts.errorPrefix}_unavailable`,
      `${opts.railName} is not configured on this server.`,
    )
  }

  const targetUrl = resolveProxyUrl(opts.cfg.apiUrl, c.req.url, opts.prefix)
  const method = c.req.method.toUpperCase()
  const subpath = new URL(targetUrl).pathname
  const headers: Record<string, string> = {
    ...buildProxyAuthHeaders(opts.authMode ?? 'both', opts.cfg.apiKey),
    accept: c.req.header('accept') ?? 'application/json',
  }
  let body: string | undefined

  if (method !== 'GET' && method !== 'HEAD') {
    const rawBody = await c.req.text()

    if (rawBody.length > 0) {
      body = rawBody
      headers['content-type'] = c.req.header('content-type') ?? 'application/json'
    }
  }

  const teamId = c.get('teamId')
  const attempt = opts.metering
    ? await beginExternalUsageAttempt(
        {
          teamId,
          userId: c.get('userId'),
          provider: opts.metering.provider,
          operation: `${method} ${subpath}`,
          estimatedUpstreamCostUsd: opts.metering.estimateUpstreamUsd(subpath, method),
        },
        opts.metering.usageDeps,
      )
    : null

  let response: Response

  try {
    response = await opts.fetchFn(targetUrl, {
      method,
      headers,
      redirect: 'error',
      ...(body !== undefined ? { body } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (err) {
    if (opts.metering && attempt) {
      await settleExternalUsageAttempt(
        {
          attemptId: attempt.attemptId,
          teamId,
          succeeded: false,
          upstreamCostUsd: 0,
          startedAtMs: attempt.startedAtMs,
        },
        opts.metering.usageDeps,
      )
    }
    logEvent('warn', 'growth_tools.proxy.upstream_error', {
      rail: opts.errorPrefix,
      method,
      target_host: new URL(targetUrl).host,
      error: err instanceof Error ? err.message : String(err),
    })
    throw new AppError(
      502,
      `${opts.errorPrefix}_failed`,
      `${opts.railName} upstream request failed or redirected.`,
    )
  }

  if (!response.ok) {
    if (opts.metering && attempt) {
      await settleExternalUsageAttempt(
        {
          attemptId: attempt.attemptId,
          teamId,
          succeeded: false,
          upstreamCostUsd: 0,
          httpStatus: response.status,
          externalCallId: opts.metering.extractCallId?.(response) ?? null,
          startedAtMs: attempt.startedAtMs,
        },
        opts.metering.usageDeps,
      )
    }
    const payload = await parseUpstreamJson(response)

    throw new AppError(
      mapProxyErrorStatus(response.status),
      `${opts.errorPrefix}_failed`,
      `${opts.railName} request failed (HTTP ${String(response.status)})${upstreamErrorSummary(payload)}`,
    )
  }

  if (opts.metering && attempt) {
    const upstreamCostUsd = opts.metering.resolveUpstreamUsd
      ? opts.metering.resolveUpstreamUsd(subpath, method, response)
      : opts.metering.estimateUpstreamUsd(subpath, method)

    await settleExternalUsageAttempt(
      {
        attemptId: attempt.attemptId,
        teamId,
        succeeded: true,
        upstreamCostUsd,
        httpStatus: response.status,
        externalCallId: opts.metering.extractCallId?.(response) ?? null,
        startedAtMs: attempt.startedAtMs,
      },
      opts.metering.usageDeps,
    )
  }

  const payloadBytes =
    response.status === 204 || response.status === 205
      ? new ArrayBuffer(0)
      : await response.arrayBuffer()

  return buildPassThroughResponse(response, payloadBytes)
}
