import { describe, expect, test } from 'bun:test'

import { OutboundBlockedError } from '@/lib/net/safe-outbound'

import { extractBusinessContextFromUrl, parseBusinessContextHtml } from './extract'
import { enrichBusinessContextWithAi } from './extract-ai'
import { discoverKeySubpages } from './extract-crawl'
import { formatBusinessContextPrompt } from './prompt'

const SAMPLE_HTML = `<!doctype html>
<html>
  <head>
    <title>Vellum &amp; Vale — Mineral Skincare</title>
    <meta property="og:site_name" content="Vellum &amp; Vale" />
    <meta name="description" content="Botanical skincare engineered for humid climates." />
    <meta name="theme-color" content="#3c5a45" />
    <meta property="og:image" content="/assets/logo.png" />
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600&family=Inter:wght@400;600&display=swap" />
    <style>
      :root { --accent: #c77d38; --bg: #f6f2ea; --accent-hover: #c77d38; }
    </style>
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": "Cedar Mist Serum",
        "description": "Lightweight hydration serum.",
        "offers": { "price": "48", "priceCurrency": "$" }
      }
    </script>
  </head>
  <body>
    <h1>Mineral coolness, cedar warmth.</h1>
    <a href="https://x.com/vellumvale">X</a>
    <a href="https://instagram.com/vellumvale">IG</a>
  </body>
</html>`

describe('business-context extraction & prompt formatting', () => {
  test('parseBusinessContextHtml extracts brand kit, fonts, palette, products, handles, and anti-slop defaults', () => {
    const draft = parseBusinessContextHtml(SAMPLE_HTML, 'https://vellumvale.com/')

    expect(draft.companyName).toBe('Vellum & Vale')
    expect(draft.tagline).toBe('Mineral coolness, cedar warmth.')
    expect(draft.overview).toBe('Botanical skincare engineered for humid climates.')
    expect(draft.brandKit?.colors?.primary).toBe('#3c5a45')
    expect(draft.brandKit?.colors?.secondary).toBe('#c77d38')
    expect(draft.brandKit?.fonts).toEqual({ heading: 'Cormorant Garamond', body: 'Inter' })
    expect(draft.brandKit?.logoUrl).toBe('https://vellumvale.com/assets/logo.png')
    expect(draft.brandKit?.neverSay?.length).toBeGreaterThan(0)
    expect(draft.products?.[0]).toMatchObject({
      name: 'Cedar Mist Serum',
      price: '$48',
    })
    expect(draft.socialHandles).toEqual([
      { platform: 'x', handle: 'vellumvale', url: 'https://x.com/vellumvale' },
      { platform: 'instagram', handle: 'vellumvale', url: 'https://instagram.com/vellumvale' },
    ])
  })

  test('extractBusinessContextFromUrl propagates SSRF OutboundBlockedError as 400 AppError', async () => {
    await expect(
      extractBusinessContextFromUrl('http://127.0.0.1/admin', () =>
        Promise.reject(new OutboundBlockedError('private / loopback IP is not allowed', 400)),
      ),
    ).rejects.toMatchObject({ status: 400, code: 'blocked_url' })
  })

  test('formatBusinessContextPrompt renders compact shared context including anti-slop rules', () => {
    const draft = parseBusinessContextHtml(SAMPLE_HTML, 'https://vellumvale.com/')
    const block = formatBusinessContextPrompt({
      ...draft,
      icp: { audience: 'Founders in humid cities', painPoints: ['Heavy greasy creams'] },
    })

    expect(block).toContain('## Shared Business Context')
    expect(block).toContain('Vellum & Vale')
    expect(block).toContain('#3c5a45')
    expect(block).toContain('NEVER say (anti-slop rules)')
    expect(block).toContain('Cedar Mist Serum ($48)')
    expect(block).toContain('Founders in humid cities')
    expect(formatBusinessContextPrompt(null)).toBeNull()
  })

  test('preserves apostrophes inside double-quoted meta content and prefers icon over og:image', () => {
    const html = `<!doctype html>
<html>
  <head>
    <meta name="description" content="Generic AI doesn't run your ops. Cerin's agents do." />
    <meta property="og:image" content="https://cerin.ai/og-wide-card.png" />
    <link rel="apple-touch-icon" href="/apple-icon.png" />
    <link rel="icon" href="/favicon.svg" />
  </head>
  <body>
    <a href="/about">About</a>
    <a href="/pricing">Pricing</a>
    <a href="https://evil.example/pricing">Off-origin</a>
  </body>
</html>`
    const draft = parseBusinessContextHtml(html, 'https://cerin.ai/')

    expect(draft.overview).toBe("Generic AI doesn't run your ops. Cerin's agents do.")
    expect(draft.brandKit?.logoUrl).toBe('https://cerin.ai/apple-icon.png')
    expect(discoverKeySubpages(html, 'https://cerin.ai/', 3)).toEqual([
      'https://cerin.ai/about',
      'https://cerin.ai/pricing',
    ])
  })

  test('enrichBusinessContextWithAi crawls same-origin subpages, merges AI synthesis while preserving HTML logo/fonts/colors, and degrades gracefully on error', async () => {
    const homeHtml = `<!doctype html>
<html>
  <head>
    <title>Cerin</title>
    <meta name="theme-color" content="#0e0e10" />
    <link rel="icon" href="/mark.svg" />
  </head>
  <body>
    <h1>AI agents for real teams</h1>
    <a href="/pricing">Pricing</a>
  </body>
</html>`
    const htmlDraft = parseBusinessContextHtml(homeHtml, 'https://cerin.ai/')
    const crawled: string[] = []

    const pageFetch = (async (url: string) => {
      crawled.push(url)

      return new Response('<html><body><h2>Starter $49/mo</h2></body></html>', { status: 200 })
    }) as unknown as NonNullable<Parameters<typeof enrichBusinessContextWithAi>[3]>['fetchFn']

    const llmFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  companyName: 'Cerin',
                  overview: 'Autonomous cloud and desktop agents connected to team tools.',
                  icp: {
                    audience: 'Engineering and growth teams',
                    painPoints: ['Fragmented ops tooling'],
                    buyingTriggers: ['Scaling output without headcount'],
                  },
                  products: [{ id: 'starter', name: 'Starter Box', price: '$49/mo' }],
                  brandKit: {
                    toneOfVoice: ['Direct', 'Technical'],
                    visualStyle: ['Monochrome editorial'],
                    doSay: ['Ship with verification'],
                    neverSay: ['Revolutionary'],
                  },
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch

    const enriched = await enrichBusinessContextWithAi(homeHtml, 'https://cerin.ai/', htmlDraft, {
      apiKey: 'sk-or-test',
      upstreamUrl: 'https://openrouter.test/api',
      model: 'deepseek/deepseek-v3.2',
      fetchFn: pageFetch,
      llmFetchFn: llmFetch,
    })

    expect(crawled).toEqual(['https://cerin.ai/pricing'])
    expect(enriched.overview).toBe('Autonomous cloud and desktop agents connected to team tools.')
    expect(enriched.icp?.audience).toBe('Engineering and growth teams')
    expect(enriched.products?.[0]?.name).toBe('Starter Box')
    expect(enriched.brandKit?.toneOfVoice).toEqual(['Direct', 'Technical'])
    expect(enriched.brandKit?.logoUrl).toBe('https://cerin.ai/mark.svg')
    expect(enriched.brandKit?.colors?.primary).toBe('#0e0e10')

    // Graceful fallback when LLM fails
    const fallback = await enrichBusinessContextWithAi(homeHtml, 'https://cerin.ai/', htmlDraft, {
      apiKey: 'sk-or-test',
      fetchFn: pageFetch,
      llmFetchFn: (async () =>
        new Response('upstream 502', { status: 502 })) as unknown as typeof fetch,
    })

    expect(fallback).toEqual(htmlDraft)
  })

  test('extractBusinessContextFromUrl aborts stalled DNS/fetch at the shared deadline', async () => {
    const start = Date.now()

    await expect(
      extractBusinessContextFromUrl(
        'https://stalled.example/',
        () => new Promise<Response>(() => {}),
        { deadlineMs: start + 120 },
      ),
    ).rejects.toMatchObject({ status: 502, code: 'extract_fetch_failed' })
    expect(Date.now() - start).toBeLessThan(1_000)
  })
})
