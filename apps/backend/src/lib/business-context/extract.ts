import { AppError } from '@/lib/errors'
import { OutboundBlockedError, pinnedFetch } from '@/lib/net/safe-outbound'

import { enrichBusinessContextWithAi } from './extract-ai'
import { parseBusinessContextHtml } from './extract-html'

import type { AiEnrichDeps } from './extract-ai'
import type { BusinessContextInput } from '@/models/business-context'

export { parseBusinessContextHtml }

const MAX_HTML_BYTES = 512 * 1024
const TOTAL_EXTRACT_BUDGET_MS = 20_000
const FETCH_TIMEOUT_MS = 8_000
const MAX_REDIRECTS = 2

function normalizeInputUrl(raw: string): string {
  const trimmed = raw.trim()
  const withScheme = /^https?:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`

  try {
    return new URL(withScheme).toString()
  } catch {
    throw new AppError(400, 'invalid_url', 'Provide a valid http:// or https:// website URL.')
  }
}

async function readBoundedText(response: Response): Promise<string> {
  const body = response.body as ReadableStream<Uint8Array> | null

  if (!body) return ''
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let out = ''

  while (total < MAX_HTML_BYTES) {
    const chunk = await reader.read()

    if (chunk.done) break
    const bytes = chunk.value
    const remaining = MAX_HTML_BYTES - total
    const slice = bytes.byteLength > remaining ? bytes.subarray(0, remaining) : bytes

    out += decoder.decode(slice, { stream: true })
    total += slice.byteLength
  }
  await reader.cancel().catch(() => null)

  return out
}

async function raceTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('extract_timeout')), timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export type ExtractFetchFn = typeof pinnedFetch

/** Fetches a public website safely (SSRF-checked), discovers key subpages, and extracts a Business Context draft. */
export async function extractBusinessContextFromUrl(
  rawUrl: string,
  fetchFn: ExtractFetchFn = pinnedFetch,
  aiDeps?: AiEnrichDeps,
): Promise<BusinessContextInput> {
  let currentUrl = normalizeInputUrl(rawUrl)
  const deadlineMs = aiDeps?.deadlineMs ?? Date.now() + TOTAL_EXTRACT_BUDGET_MS

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: Response
    const remainingMs = deadlineMs - Date.now()

    if (remainingMs <= 0) {
      throw new AppError(502, 'extract_fetch_failed', 'Website fetch timed out.')
    }
    const hopTimeout = Math.min(FETCH_TIMEOUT_MS, remainingMs)

    try {
      // Race against the deadline so even stalled DNS resolution before pinnedRequest aborts on time.
      response = await raceTimeout(
        fetchFn(currentUrl, {
          method: 'GET',
          headers: {
            'user-agent': 'CerinBot/1.0 (+https://cerin.ai)',
            accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          },
          signal: AbortSignal.timeout(hopTimeout),
        }),
        hopTimeout,
      )
    } catch (err) {
      if (err instanceof OutboundBlockedError) {
        throw new AppError(err.status, 'blocked_url', err.message)
      }
      throw new AppError(502, 'extract_fetch_failed', 'Could not reach the target website.')
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')

      if (!location || hop === MAX_REDIRECTS) {
        throw new AppError(502, 'extract_redirect_failed', 'Website redirected too many times.')
      }
      currentUrl = new URL(location, currentUrl).toString()
      continue
    }

    if (!response.ok) {
      throw new AppError(
        502,
        'extract_fetch_failed',
        `Website returned HTTP ${String(response.status)}.`,
      )
    }

    const html = await readBoundedText(response)
    const htmlDraft = parseBusinessContextHtml(html, currentUrl)

    return enrichBusinessContextWithAi(html, currentUrl, htmlDraft, {
      fetchFn,
      deadlineMs,
      ...aiDeps,
    })
  }

  throw new AppError(502, 'extract_fetch_failed', 'Could not fetch website content.')
}
