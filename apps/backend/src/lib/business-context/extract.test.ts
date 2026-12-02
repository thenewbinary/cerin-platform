import { describe, expect, test } from 'bun:test'

import { OutboundBlockedError } from '@/lib/net/safe-outbound'

import { extractBusinessContextFromUrl, parseBusinessContextHtml } from './extract'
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
})
