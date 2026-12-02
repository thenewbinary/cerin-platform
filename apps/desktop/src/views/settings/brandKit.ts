import type {
  BrandKit,
  BusinessCompetitor,
  BusinessContextInput,
  BusinessProduct,
  BusinessSocialHandle,
} from '../../types/business-context'

// The backend's limits (apps/backend/src/models/business-context.ts), so a save never trips them.
export const LIMITS = {
  companyName: 160,
  websiteUrl: 500,
  tagline: 300,
  overview: 4000,
  audience: 500,
  color: 32,
  font: 80,
  url: 500,
  toneOfVoice: { items: 12, length: 80 },
  phrasing: { items: 20, length: 200 },
  products: 50,
  socialHandles: 30,
  competitors: 30,
} as const

export type ColorRole = 'primary' | 'secondary' | 'accent'

/** What the form edits: every field a string or a list, never undefined. */
export type BrandKitDraft = {
  companyName: string
  websiteUrl: string
  tagline: string
  overview: string
  audience: string
  colors: Record<ColorRole, string>
  headingFont: string
  bodyFont: string
  logoUrl: string
  toneOfVoice: string[]
  doSay: string[]
  neverSay: string[]
  products: BusinessProduct[]
  socialHandles: BusinessSocialHandle[]
  competitors: BusinessCompetitor[]
}

export function toDraft(context: BusinessContextInput | null | undefined): BrandKitDraft {
  const kit = context?.brandKit

  return {
    companyName: context?.companyName ?? '',
    websiteUrl: context?.websiteUrl ?? '',
    tagline: context?.tagline ?? '',
    overview: context?.overview ?? '',
    audience: context?.icp?.audience ?? '',
    colors: {
      primary: kit?.colors?.primary ?? '',
      secondary: kit?.colors?.secondary ?? '',
      accent: kit?.colors?.accent ?? '',
    },
    headingFont: kit?.fonts?.heading ?? '',
    bodyFont: kit?.fonts?.body ?? '',
    logoUrl: kit?.logoUrl ?? '',
    toneOfVoice: kit?.toneOfVoice ?? [],
    doSay: kit?.doSay ?? [],
    neverSay: kit?.neverSay ?? [],
    products: context?.products ?? [],
    socialHandles: context?.socialHandles ?? [],
    competitors: context?.competitors ?? [],
  }
}

const clip = (value: string | undefined, max: number) => (value ?? '').trim().slice(0, max)

/** A trimmed value, or undefined when nothing is left. */
function optional(value: string | undefined, max: number): string | undefined {
  return clip(value, max) || undefined
}

/** Defined fields only, so an object compares and serializes the same however it was built. */
function compact<T extends object>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined)

  return entries.length > 0 ? (Object.fromEntries(entries) as T) : undefined
}

function cleanList(items: string[], max: { items: number; length: number }) {
  const list = parseChips(items.join('\n'), max.length).slice(0, max.items)

  return list.length > 0 ? list : undefined
}

/**
 * The PUT body for a draft. The backend `$set`s each top-level key it gets, so a
 * field cleared here is sent empty when the saved record had it, and omitted
 * otherwise. `icp` and `brandKit` are replaced whole, so the parts this form does
 * not edit (pain points, palette, visual style…) are carried over from `base`.
 */
export function toInput(
  draft: BrandKitDraft,
  base: BusinessContextInput | null = null,
): BusinessContextInput {
  const scalar = (key: 'companyName' | 'websiteUrl' | 'tagline' | 'overview') => {
    const value = clip(draft[key], LIMITS[key])

    return value || (base?.[key] ? '' : undefined)
  }
  const list = <T>(key: 'products' | 'socialHandles' | 'competitors', items: T[]) =>
    items.length > 0 || base?.[key]?.length ? items : undefined
  const brandKit: BrandKit = {
    ...base?.brandKit,
    colors: compact({
      ...base?.brandKit?.colors,
      primary: optional(draft.colors.primary, LIMITS.color),
      secondary: optional(draft.colors.secondary, LIMITS.color),
      accent: optional(draft.colors.accent, LIMITS.color),
    }),
    fonts: compact({
      heading: optional(draft.headingFont, LIMITS.font),
      body: optional(draft.bodyFont, LIMITS.font),
    }),
    logoUrl: optional(draft.logoUrl, LIMITS.url),
    toneOfVoice: cleanList(draft.toneOfVoice, LIMITS.toneOfVoice),
    doSay: cleanList(draft.doSay, LIMITS.phrasing),
    neverSay: cleanList(draft.neverSay, LIMITS.phrasing),
  }

  return (
    compact({
      companyName: scalar('companyName'),
      websiteUrl: scalar('websiteUrl'),
      tagline: scalar('tagline'),
      overview: scalar('overview'),
      icp: emptied(
        compact({ ...base?.icp, audience: optional(draft.audience, LIMITS.audience) }),
        base?.icp,
      ),
      brandKit: emptied(compact(brandKit), base?.brandKit),
      products: list('products', cleanProducts(draft.products)),
      socialHandles: list('socialHandles', cleanHandles(draft.socialHandles)),
      competitors: list('competitors', cleanCompetitors(draft.competitors)),
    }) ?? {}
  )
}

/** `value`, or `{}` when the form emptied an object the saved record had, so `$set` clears it. */
function emptied<T extends object>(value: T | undefined, saved: T | undefined): T | undefined {
  return value ?? (saved ? ({} as T) : undefined)
}

function cleanProducts(products: BusinessProduct[]): BusinessProduct[] {
  return products
    .flatMap((p) => {
      const name = clip(p.name, 160)

      if (!name) return []

      return [
        compact({
          id: clip(p.id, 64) || newItemId(),
          name,
          summary: optional(p.summary, 500),
          price: optional(p.price, 64),
          url: optional(p.url, LIMITS.url),
          imageUrl: optional(p.imageUrl, LIMITS.url),
        }) as BusinessProduct,
      ]
    })
    .slice(0, LIMITS.products)
}

function cleanHandles(handles: BusinessSocialHandle[]): BusinessSocialHandle[] {
  return handles
    .flatMap((h) => {
      const platform = clip(h.platform, 40)
      const handle = clip(h.handle, 120)

      if (!platform || !handle) return []

      return [
        compact({ platform, handle, url: optional(h.url, LIMITS.url) }) as BusinessSocialHandle,
      ]
    })
    .slice(0, LIMITS.socialHandles)
}

function cleanCompetitors(competitors: BusinessCompetitor[]): BusinessCompetitor[] {
  return competitors
    .flatMap((c) => {
      const name = clip(c.name, 120)

      if (!name) return []

      return [
        compact({
          name,
          url: optional(c.url, LIMITS.url),
          handle: optional(c.handle, 120),
          notes: optional(c.notes, 500),
        }) as BusinessCompetitor,
      ]
    })
    .slice(0, LIMITS.competitors)
}

/**
 * `current` with its blanks filled in from what a website extraction found. Anything
 * already typed is kept, saved or not; the website URL becomes the page that was read.
 */
export function mergeExtractedDraft(
  current: BrandKitDraft,
  extracted: BusinessContextInput,
): BrandKitDraft {
  const found = toDraft(extracted)
  const merged = { ...current, colors: { ...current.colors } }

  for (const key of Object.keys(current) as (keyof BrandKitDraft)[]) {
    const mine = current[key]

    if ((typeof mine === 'string' || Array.isArray(mine)) && mine.length === 0)
      Object.assign(merged, { [key]: found[key] })
  }
  for (const role of Object.keys(merged.colors) as ColorRole[])
    merged.colors[role] ||= found.colors[role]

  return { ...merged, websiteUrl: found.websiteUrl || current.websiteUrl }
}

/**
 * Drafts with unsaved edits, by team, so leaving the section and coming back
 * does not lose them. An entry goes away once the draft matches what is saved.
 */
export const unsavedDrafts = new Map<string, BrandKitDraft>()

/** Edits made to each team's draft, so a save that lands after a newer edit leaves that edit alone. */
export const editCounts = new Map<string, number>()

/** Whether saving the draft would change what is stored. */
export function isDirty(draft: BrandKitDraft, base: BusinessContextInput | null): boolean {
  return JSON.stringify(toInput(draft, base)) !== JSON.stringify(toInput(toDraft(base), base))
}

/** Phrases typed or pasted as one line: split on commas and new lines, trimmed, without repeats. */
export function parseChips(text: string, maxLength = 200): string[] {
  const seen = new Set<string>()

  return text.split(/[,\n]/).flatMap((part) => {
    const chip = part.trim().slice(0, maxLength)
    const key = chip.toLowerCase()

    if (!chip || seen.has(key)) return []
    seen.add(key)

    return [chip]
  })
}

/** `existing` plus the new phrases in `text`, capped at `max.items`. */
export function addChips(
  existing: string[],
  text: string,
  max: { items: number; length: number },
): string[] {
  return parseChips([...existing, text].join('\n'), max.length).slice(0, max.items)
}

/** `#rrggbb` in lower case for a 3- or 6-digit hex color, with or without its `#`; else null. */
export function normalizeHex(value: string): string | null {
  const hex = value.trim().replace(/^#/, '').toLowerCase()

  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${hex.replace(/./g, '$&$&')}`

  return null
}

export const isValidHex = (value: string) => normalizeHex(value) !== null

export function newItemId(): string {
  return crypto.randomUUID()
}
