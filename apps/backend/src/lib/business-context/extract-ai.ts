import { config } from '@/config'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { businessContextInputSchema } from '@/models/business-context'

import { discoverKeySubpages, extractVisibleText, trimTrailingSlashes } from './extract-crawl'

import type { ExtractFetchFn } from './extract'
import type { BusinessContextInput } from '@/models/business-context'

const SUBPAGE_TIMEOUT_MS = 3_500
const SUBPAGE_MAX_BYTES = 256 * 1024
const AI_TIMEOUT_MS = 12_000
const MIN_AI_BUDGET_MS = 1_500

async function fetchSubpageText(
  url: string,
  fetchFn: ExtractFetchFn,
  timeoutMs: number,
): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    const response = await Promise.race([
      fetchFn(url, {
        method: 'GET',
        headers: {
          'user-agent': 'CerinBot/1.0 (+https://cerin.ai)',
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(timeoutMs),
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('subpage_timeout')), timeoutMs)
      }),
    ])

    if (!response.ok) return null
    const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()

    if (!reader) return null
    const decoder = new TextDecoder()
    let total = 0
    let html = ''

    while (total < SUBPAGE_MAX_BYTES) {
      const chunk = await reader.read()

      if (chunk.done) break
      const remaining = SUBPAGE_MAX_BYTES - total
      const slice =
        chunk.value.byteLength > remaining ? chunk.value.subarray(0, remaining) : chunk.value

      html += decoder.decode(slice, { stream: true })
      total += slice.byteLength
    }
    await reader.cancel().catch(() => null)
    const text = extractVisibleText(html, 4_000)

    return text ? `[${url}]\n${text}` : null
  } catch {
    return null
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function stripCodeFence(raw: string): string {
  const trimmed = raw.trim()

  if (!trimmed.startsWith('```')) return trimmed
  const firstNewline = trimmed.indexOf('\n')
  const closingFence = trimmed.lastIndexOf('```')

  if (firstNewline === -1 || closingFence <= firstNewline) return trimmed

  return trimmed.slice(firstNewline + 1, closingFence).trim()
}

function extractJsonObject(raw: string): unknown {
  const candidate = stripCodeFence(raw)

  try {
    return JSON.parse(candidate)
  } catch {
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')

    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1))
    }
    throw new Error('No JSON object found in AI response')
  }
}

type ProductEntry = NonNullable<BusinessContextInput['products']>[number]

function mergeProducts(
  htmlProducts: ProductEntry[] | undefined,
  aiProducts: ProductEntry[] | undefined,
): ProductEntry[] | undefined {
  if (!aiProducts?.length) return htmlProducts
  if (!htmlProducts?.length) return aiProducts

  const byName = new Map<string, ProductEntry>()

  for (const prod of htmlProducts) byName.set(prod.name.trim().toLowerCase(), prod)

  const merged: ProductEntry[] = []
  const seen = new Set<string>()

  for (const aiProd of aiProducts) {
    const key = aiProd.name.trim().toLowerCase()
    const base = byName.get(key)

    seen.add(key)
    merged.push(
      base
        ? {
            ...base,
            ...aiProd,
            id: base.id || aiProd.id,
            price: base.price ?? aiProd.price,
            url: base.url ?? aiProd.url,
            imageUrl: base.imageUrl ?? aiProd.imageUrl,
          }
        : aiProd,
    )
  }

  for (const base of htmlProducts) {
    if (!seen.has(base.name.trim().toLowerCase())) merged.push(base)
  }

  return merged.slice(0, 50)
}

function mergeAiIntoHtmlDraft(
  htmlDraft: BusinessContextInput,
  ai: Partial<BusinessContextInput>,
): BusinessContextInput {
  const mergedBrandKit = {
    ...htmlDraft.brandKit,
    ...(ai.brandKit?.toneOfVoice?.length ? { toneOfVoice: ai.brandKit.toneOfVoice } : {}),
    ...(ai.brandKit?.visualStyle?.length ? { visualStyle: ai.brandKit.visualStyle } : {}),
    ...(ai.brandKit?.doSay?.length ? { doSay: ai.brandKit.doSay } : {}),
    ...(ai.brandKit?.neverSay?.length ? { neverSay: ai.brandKit.neverSay } : {}),
    ...(htmlDraft.brandKit?.colors
      ? { colors: htmlDraft.brandKit.colors }
      : ai.brandKit?.colors
        ? { colors: ai.brandKit.colors }
        : {}),
    ...(htmlDraft.brandKit?.fonts ? { fonts: htmlDraft.brandKit.fonts } : {}),
    ...(htmlDraft.brandKit?.logoUrl ? { logoUrl: htmlDraft.brandKit.logoUrl } : {}),
  }
  const products = mergeProducts(htmlDraft.products, ai.products)

  return {
    ...htmlDraft,
    ...(ai.companyName ? { companyName: ai.companyName } : {}),
    ...(ai.tagline ? { tagline: ai.tagline } : {}),
    ...(ai.overview ? { overview: ai.overview } : {}),
    ...(ai.icp ? { icp: ai.icp } : {}),
    ...(products?.length ? { products } : {}),
    ...(ai.competitors?.length ? { competitors: ai.competitors } : {}),
    ...(ai.socialHandles?.length && !htmlDraft.socialHandles?.length
      ? { socialHandles: ai.socialHandles }
      : {}),
    brandKit: mergedBrandKit,
  }
}

export type AiEnrichDeps = {
  apiKey?: string
  upstreamUrl?: string
  model?: string
  deadlineMs?: number
  fetchFn?: ExtractFetchFn
  llmFetchFn?: typeof fetch
}

/**
 * Crawls up to 3 high-signal same-origin subpages and uses an LLM synthesis pass
 * (when configured) to populate ICP, products, competitors, voice, and overview.
 * Bounds total work inside `deadlineMs` and falls back cleanly to `htmlDraft` on error.
 */
export async function enrichBusinessContextWithAi(
  homepageHtml: string,
  pageUrl: string,
  htmlDraft: BusinessContextInput,
  overrides: AiEnrichDeps = {},
): Promise<BusinessContextInput> {
  const apiKey = overrides.apiKey ?? config.modelRouter.extractorApiKey

  if (!apiKey) return htmlDraft

  const deadlineMs = overrides.deadlineMs ?? Date.now() + SUBPAGE_TIMEOUT_MS + AI_TIMEOUT_MS
  const pageFetch = overrides.fetchFn ?? pinnedFetch
  const llmFetch = overrides.llmFetchFn ?? fetch
  const upstreamUrl = trimTrailingSlashes(overrides.upstreamUrl ?? config.modelRouter.upstreamUrl)
  const model = overrides.model ?? config.modelRouter.models.fast

  const subpageBudget = Math.min(
    SUBPAGE_TIMEOUT_MS,
    Math.max(0, deadlineMs - Date.now() - MIN_AI_BUDGET_MS),
  )
  const subpageUrls = subpageBudget >= 500 ? discoverKeySubpages(homepageHtml, pageUrl, 3) : []
  const subpages = (
    await Promise.all(subpageUrls.map((u) => fetchSubpageText(u, pageFetch, subpageBudget)))
  ).filter((text): text is string => Boolean(text))

  const aiBudget = Math.min(AI_TIMEOUT_MS, deadlineMs - Date.now())

  if (aiBudget < MIN_AI_BUDGET_MS) return htmlDraft

  const corpus = [`[${pageUrl}]\n${extractVisibleText(homepageHtml, 8_000)}`, ...subpages].join(
    '\n\n',
  )

  const systemPrompt = [
    'You extract a factual Brand Kit and Shared Business Context JSON object from website copy.',
    'Return ONLY valid JSON matching this exact schema (omit fields that are not clearly supported by the copy):',
    '{"companyName":string,"tagline":string,"overview":string,"icp":{"audience":string,"painPoints":string[],"buyingTriggers":string[]},"products":[{"id":string,"name":string,"summary":string,"price":string,"url":string}],"competitors":[{"name":string,"url":string,"notes":string}],"brandKit":{"toneOfVoice":string[],"visualStyle":string[],"doSay":string[],"neverSay":string[]}}',
    'Rules: stay strictly grounded in the provided pages, never invent prices or fake URLs, keep strings crisp, avoid marketing fluff, and never use em dashes.',
  ].join('\n')

  try {
    const response = await llmFetch(`${upstreamUrl}/v1/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        'http-referer': 'https://cerin.ai',
        'x-title': 'Cerin Brand Discovery',
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 1200,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `Website URL: ${pageUrl}\nInitial metadata: ${JSON.stringify({ companyName: htmlDraft.companyName, tagline: htmlDraft.tagline, overview: htmlDraft.overview })}\n\nWebsite content:\n${corpus}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(aiBudget),
    })

    if (!response.ok) return htmlDraft
    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const content = data.choices?.[0]?.message?.content

    if (!content) return htmlDraft
    const parsed = businessContextInputSchema.partial().safeParse(extractJsonObject(content))

    if (!parsed.success) return htmlDraft

    return mergeAiIntoHtmlDraft(htmlDraft, parsed.data)
  } catch {
    return htmlDraft
  }
}
