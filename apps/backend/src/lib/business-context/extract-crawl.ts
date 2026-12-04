const LINK_HREF_RE = /href=["']([^"'#]+)["']/giu
const KEY_SUBPAGE_RE =
  /^\/(about|about-us|company|pricing|plans|product|products|features|solutions|services|platform)(?:\/|$)/iu

function decodeText(raw: string): string {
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

export function trimTrailingSlashes(value: string): string {
  let end = value.length

  while (end > 0 && value[end - 1] === '/') end -= 1

  return value.slice(0, end)
}

function stripPairedBlocks(html: string, tagNames: readonly string[]): string {
  let out = html

  for (const tag of tagNames) {
    const lower = out.toLowerCase()
    const openNeedle = `<${tag}`
    const closeNeedle = `</${tag}>`
    let cursor = 0
    let result = ''

    while (cursor < out.length) {
      const start = lower.indexOf(openNeedle, cursor)

      if (start === -1) {
        result += out.slice(cursor)
        break
      }
      const nextChar = lower[start + openNeedle.length]

      if (nextChar && nextChar !== '>' && !/\s/u.test(nextChar)) {
        result += out.slice(cursor, start + openNeedle.length)
        cursor = start + openNeedle.length
        continue
      }
      result += `${out.slice(cursor, start)} `
      const close = lower.indexOf(closeNeedle, start + openNeedle.length)

      if (close === -1) break
      cursor = close + closeNeedle.length
    }
    out = result
  }

  return out
}

/** Picks the cleanest logo icon URL, preferring org.logo and icon links over wide og:image cards. */
export function extractLogoCandidate(
  html: string,
  pageUrl: string,
  orgLogo: string | undefined,
  ogImage: string | undefined,
): string | undefined {
  const resolve = (raw: string | undefined): string | undefined => {
    if (!raw) return undefined
    try {
      const parsed = new URL(raw.trim(), pageUrl)

      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
        ? parsed.toString()
        : undefined
    } catch {
      return undefined
    }
  }

  if (orgLogo) return resolve(orgLogo)
  let bestIcon: string | undefined
  let fallbackIcon: string | undefined

  for (const [tag] of html.matchAll(/<link\b[^>]*>/giu)) {
    const rel = /\brel=(?:"([^"]*)"|'([^']*)')/iu.exec(tag)
    const relVal = (rel?.[1] ?? rel?.[2] ?? '').toLowerCase()

    if (!relVal.includes('icon')) continue
    const href = /\bhref=(?:"([^"]*)"|'([^']*)')/iu.exec(tag)
    const resolved = resolve(href?.[1] ?? href?.[2])

    if (!resolved) continue
    if (
      relVal.includes('apple-touch-icon') ||
      resolved.endsWith('.svg') ||
      resolved.endsWith('.png')
    ) {
      bestIcon ??= resolved
    } else {
      fallbackIcon ??= resolved
    }
  }

  return bestIcon ?? fallbackIcon ?? resolve(ogImage)
}

export function extractVisibleText(html: string, maxChars = 10_000): string {
  const withoutScripts = stripPairedBlocks(html, ['script', 'style', 'noscript', 'svg', 'template'])
  const cleaned = withoutScripts
    .replaceAll(/<!--[\s\S]*?-->/gu, ' ')
    .replaceAll(/<\/(?:p|div|section|article|li|h[1-6]|tr|br)>/giu, '\n')
    .replaceAll(/<[^<>]+>/gu, ' ')

  return decodeText(cleaned.replaceAll(/\n+/gu, ' | ')).slice(0, maxChars)
}

/** Finds up to 3 high-signal same-origin subpages (about, pricing, products) for deeper discovery. */
export function discoverKeySubpages(html: string, baseUrl: string, limit = 3): string[] {
  const base = new URL(baseUrl)
  const seen = new Set<string>([trimTrailingSlashes(base.pathname) || '/'])
  const urls: string[] = []

  for (const match of html.matchAll(LINK_HREF_RE)) {
    const rawHref = match[1]?.trim()

    if (!rawHref) continue
    try {
      const parsed = new URL(rawHref, baseUrl)

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
      if (parsed.origin !== base.origin) continue
      const normPath = trimTrailingSlashes(parsed.pathname) || '/'

      if (seen.has(normPath) || !KEY_SUBPAGE_RE.test(normPath)) continue
      seen.add(normPath)
      parsed.hash = ''
      urls.push(parsed.toString())
      if (urls.length >= limit) break
    } catch {
      // Ignore invalid links.
    }
  }

  return urls
}
