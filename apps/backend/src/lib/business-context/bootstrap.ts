import { z } from 'zod'

import type { BusinessContextInput, BusinessContextRecord } from '@/models/business-context'

export const bootstrapBusinessSchema = z.object({
  url: z.string().trim().min(3).max(500),
  channels: z
    .array(z.enum(['tiktok', 'instagram', 'twitter', 'linkedin', 'youtube', 'facebook']))
    .max(6)
    .optional(),
  createSocialDashboard: z.boolean().default(true),
  dashboardName: z.string().trim().min(1).max(200).optional(),
})

function preferNonEmpty(existing?: string, fallback?: string): string | undefined {
  return existing && existing.length > 0 ? existing : fallback
}

function preferList<T>(existing?: T[], fallback?: T[]): T[] | undefined {
  return existing && existing.length > 0 ? existing : fallback
}

/** Non-destructive merge: keeps founder-authored fields and fills blanks from extracted site metadata. */
export function mergeDraftIntoExisting(
  existing: BusinessContextRecord | null,
  draft: BusinessContextInput,
): BusinessContextInput {
  if (!existing) return draft

  return {
    companyName: preferNonEmpty(existing.companyName, draft.companyName),
    websiteUrl: draft.websiteUrl ?? existing.websiteUrl,
    tagline: preferNonEmpty(existing.tagline, draft.tagline),
    overview: preferNonEmpty(existing.overview, draft.overview),
    icp: existing.icp ?? draft.icp,
    brandKit: {
      ...draft.brandKit,
      ...existing.brandKit,
      colors: { ...draft.brandKit?.colors, ...existing.brandKit?.colors },
      fonts: { ...draft.brandKit?.fonts, ...existing.brandKit?.fonts },
      neverSay: preferList(existing.brandKit?.neverSay, draft.brandKit?.neverSay),
    },
    products: preferList(existing.products, draft.products),
    socialHandles: preferList(existing.socialHandles, draft.socialHandles),
    competitors: existing.competitors,
    assets: preferList(existing.assets, draft.assets),
  }
}

/** Builds a concrete first-run Growth Bot kickoff prompt grounded in the bootstrapped Brand Kit. */
export function buildGrowthBotMissionPrompt(opts: {
  companyName?: string
  websiteUrl?: string
  tagline?: string
  channels?: string[]
  dashboardId?: string
}): string {
  const brand = opts.companyName?.trim() || opts.websiteUrl?.trim() || 'this business'
  const channelList =
    opts.channels && opts.channels.length > 0
      ? opts.channels.join(', ')
      : 'TikTok, Instagram, and X'
  const lines = [
    `Bootstrap our first weekly growth cycle for ${brand}.`,
    opts.tagline ? `Positioning: ${opts.tagline}` : null,
    `Target channels: ${channelList}.`,
    '1. Run Stage 1 niche & competitor outlier research (ScrapeCreators) to find 3–5 proven hooks.',
    '2. Draft 3 brand-aligned posts (awaiting founder sign-off — never auto-publish) using our Shared Brand Kit.',
    opts.dashboardId
      ? `3. Report the Weekly Brief, Content Calendar, and Winning Hooks Radar to Social Command Center (${opts.dashboardId}).`
      : '3. Report the Weekly Brief, Content Calendar, and Winning Hooks Radar to our Social Command Center.',
  ].filter(Boolean)

  return lines.join('\n')
}
