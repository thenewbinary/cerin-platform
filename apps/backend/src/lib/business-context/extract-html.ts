import { extractLogoCandidate } from './extract-crawl'

import type { BusinessContextInput } from '@/models/business-context'

const SOCIAL_HOSTS: [string, string[]][] = [
  ['x', ['x.com', 'twitter.com']],
  ['instagram', ['instagram.com']],
  ['tiktok', ['tiktok.com']],
  ['youtube', ['youtube.com', 'youtu.be']],
  ['linkedin', ['linkedin.com']],
  ['threads', ['threads.net', 'threads.com']],
  ['github', ['github.com']],
]
const HEX_COLOR_RE = /#[0-9a-f]{6}\b/giu
const LINK_HREF_RE = /href=["']([^"'#]+)["']/giu
const IGNORED_SEGMENTS = new Set(['share', 'intent', 'sharer', 'home', 'watch', 'company'])
const DEFAULT_ANTI_SLOP = [
  'In today’s fast-paced world',
  'Game-changer',
  'Unlock your potential',
  'Delve into',
  'Seamless',
]

function decodeEntities(raw: string): string {
  return raw
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll(/\s+/gu, ' ')
    .trim()
}

const stripTags = (html: string) => decodeEntities(html.replaceAll(/<[^<>]+>/gu, ' '))
const asString = (v: unknown) =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined

function matchMeta(html: string, key: string): string | undefined {
  const esc = key.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)
  // Match double- and single-quoted attribute values separately so an apostrophe
  // inside content="Generic AI doesn't..." never truncates the value.
  const quoted = `(?:"([^"]*)"|'([^']*)')`
  const attrKey = `(?:name|property)=["']${esc}["']`
  const forward = new RegExp(`<meta[^>]+${attrKey}[^>]+content=${quoted}`, 'iu').exec(html)
  const backward = forward
    ? null
    : new RegExp(`<meta[^>]+content=${quoted}[^>]+${attrKey}`, 'iu').exec(html)
  const hit = forward ?? backward
  const val = hit?.[1] ?? hit?.[2]

  return val ? decodeEntities(val) : undefined
}

function resolveUrl(candidate: string | undefined, baseUrl: string): string | undefined {
  if (!candidate) return undefined
  try {
    const resolved = new URL(candidate, baseUrl)

    return resolved.protocol === 'http:' || resolved.protocol === 'https:'
      ? resolved.toString()
      : undefined
  } catch {
    return undefined
  }
}

function collectJsonLdNodes(parsed: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (item && typeof item === 'object') out.push(item as Record<string, unknown>)
    }

    return
  }
  if (!parsed || typeof parsed !== 'object') return
  const obj = parsed as Record<string, unknown>

  if (Array.isArray(obj['@graph'])) collectJsonLdNodes(obj['@graph'], out)
  else out.push(obj)
}

function extractJsonLd(html: string): Record<string, unknown>[] {
  const results: Record<string, unknown>[] = []
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/giu

  for (const match of html.matchAll(re)) {
    const raw = match[1]?.trim()

    if (!raw) continue
    try {
      collectJsonLdNodes(JSON.parse(raw) as unknown, results)
    } catch {
      // Ignore malformed JSON-LD blocks on third-party sites.
    }
  }

  return results
}

function extractPalette(html: string, themeColor?: string): string[] {
  const counts = new Map<string, number>()

  for (const match of html.matchAll(HEX_COLOR_RE)) {
    const hex = match[0].toLowerCase()

    if (hex !== '#ffffff' && hex !== '#000000') counts.set(hex, (counts.get(hex) ?? 0) + 1)
  }
  const ranked = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex)
    .slice(0, 6)

  if (themeColor && /^#[0-9a-f]{6}$/iu.test(themeColor)) {
    const lower = themeColor.toLowerCase()

    return [lower, ...ranked.filter((c) => c !== lower)].slice(0, 6)
  }

  return ranked
}

function extractFonts(html: string): { heading?: string; body?: string } {
  const families: string[] = []

  for (const match of html.matchAll(LINK_HREF_RE)) {
    const href = match[1]

    if (!href?.includes('fonts.googleapis.com/css')) continue
    try {
      for (const rawFamily of new URL(decodeEntities(href)).searchParams.getAll('family')) {
        const name = rawFamily.split(':')[0]?.trim()

        if (name && !families.includes(name)) families.push(name)
      }
    } catch {
      // Ignore malformed font stylesheet URLs.
    }
  }
  const heading = families[0]
  const body = families[1] ?? families[0]

  return { ...(heading ? { heading } : {}), ...(body ? { body } : {}) }
}

function parseSocialLink(resolved: string) {
  try {
    const url = new URL(resolved)
    const host = url.hostname.toLowerCase().replace(/^www\./u, '')
    const hit = SOCIAL_HOSTS.find(([, hosts]) => hosts.includes(host))

    if (!hit) return null
    const seg = url.pathname
      .split('/')
      .map((s) => s.trim())
      .find((s) => s.length > 0)

    if (!seg || IGNORED_SEGMENTS.has(seg.toLowerCase())) return null

    return { platform: hit[0], handle: seg.replace(/^@/u, ''), url: resolved }
  } catch {
    return null
  }
}

function extractSocialHandles(html: string, baseUrl: string) {
  const seen = new Set<string>()
  const handles: NonNullable<BusinessContextInput['socialHandles']> = []

  for (const match of html.matchAll(LINK_HREF_RE)) {
    const resolved = resolveUrl(match[1], baseUrl)
    const parsed = resolved ? parseSocialLink(resolved) : null

    if (!parsed) continue
    const key = `${parsed.platform}:${parsed.handle.toLowerCase()}`

    if (seen.has(key)) continue
    seen.add(key)
    handles.push(parsed)
    if (handles.length >= 12) break
  }

  return handles
}

function extractProducts(jsonLd: Record<string, unknown>[], baseUrl: string) {
  const products: NonNullable<BusinessContextInput['products']> = []

  for (const node of jsonLd) {
    const type = (asString(node['@type']) ?? '').toLowerCase()
    const rawName = asString(node.name)

    if ((!type.includes('product') && !type.includes('softwareapplication')) || !rawName) continue
    const offers =
      node.offers && typeof node.offers === 'object'
        ? (node.offers as { price?: unknown; priceCurrency?: unknown })
        : undefined
    const rawPrice = asString(offers?.price)
    const price = rawPrice ? `${asString(offers?.priceCurrency) ?? '$'}${rawPrice}` : undefined
    const summary = asString(node.description)
    const productUrl = resolveUrl(asString(node.url), baseUrl)
    const imageUrl = resolveUrl(asString(node.image), baseUrl)

    products.push({
      id: `prod-${String(products.length + 1)}`,
      name: decodeEntities(rawName).slice(0, 160),
      ...(summary ? { summary: decodeEntities(summary).slice(0, 500) } : {}),
      ...(price ? { price } : {}),
      ...(productUrl ? { url: productUrl } : {}),
      ...(imageUrl ? { imageUrl } : {}),
    })
    if (products.length >= 12) break
  }

  return products
}

function buildBrandKit(html: string, pageUrl: string, org: Record<string, unknown> | undefined) {
  const palette = extractPalette(html, matchMeta(html, 'theme-color'))
  const fonts = extractFonts(html)
  const logoUrl = extractLogoCandidate(
    html,
    pageUrl,
    asString(org?.logo),
    matchMeta(html, 'og:image'),
  )

  return {
    logoUrl,
    brandKit: {
      ...(palette.length > 0
        ? {
            colors: {
              primary: palette[0],
              ...(palette[1] ? { secondary: palette[1] } : {}),
              ...(palette[2] ? { accent: palette[2] } : {}),
              palette,
            },
          }
        : {}),
      ...(fonts.heading || fonts.body ? { fonts } : {}),
      ...(logoUrl ? { logoUrl } : {}),
      neverSay: DEFAULT_ANTI_SLOP,
    },
  }
}

/** Strips scripts, styles, SVGs and tags to produce bounded readable copy for LLM discovery. */
/** Pure HTML parser turning a public website snapshot into a structured Business Context draft. */
export function parseBusinessContextHtml(html: string, pageUrl: string): BusinessContextInput {
  const jsonLd = extractJsonLd(html)
  const org = jsonLd.find(
    (node) => (asString(node['@type']) ?? '').toLowerCase() === 'organization',
  )
  const rawTitle = /<title[^>]*>([\s\S]*?)<\/title>/iu.exec(html)?.[1]
  const cleanTitle = rawTitle ? stripTags(rawTitle) : undefined
  const rawH1 = /<h1[^>]*>([\s\S]*?)<\/h1>/iu.exec(html)?.[1]
  const companyName = decodeEntities(
    matchMeta(html, 'og:site_name') ??
      asString(org?.name) ??
      cleanTitle?.split(/[|—–-]/u)[0]?.trim() ??
      new URL(pageUrl).hostname.replace(/^www\./u, ''),
  ).slice(0, 160)
  const tagline =
    (rawH1 ? stripTags(rawH1).slice(0, 300) : undefined) ??
    matchMeta(html, 'og:title') ??
    cleanTitle
  const overview =
    matchMeta(html, 'description') ??
    matchMeta(html, 'og:description') ??
    asString(org?.description)
  const { logoUrl, brandKit } = buildBrandKit(html, pageUrl, org)
  const products = extractProducts(jsonLd, pageUrl)
  const socialHandles = extractSocialHandles(html, pageUrl)

  return {
    companyName,
    websiteUrl: pageUrl,
    ...(tagline ? { tagline: tagline.slice(0, 300) } : {}),
    ...(overview ? { overview: decodeEntities(overview).slice(0, 4000) } : {}),
    brandKit,
    ...(products.length > 0 ? { products } : {}),
    ...(socialHandles.length > 0 ? { socialHandles } : {}),
    ...(logoUrl
      ? { assets: [{ id: 'brand-logo', name: `${companyName} Logo`, kind: 'logo', url: logoUrl }] }
      : {}),
  }
}
