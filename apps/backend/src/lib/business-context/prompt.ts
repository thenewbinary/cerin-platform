import { teamBusinessContext } from '@/models/business-context'

import type { BusinessContextInput } from '@/models/business-context'

const MAX_PROMPT_CHARS = 4500
const MAX_OVERVIEW_CHARS = 900

function brandKitLines(kit: BusinessContextInput['brandKit']): string[] {
  if (!kit) return []
  const out: string[] = []
  const colorParts = [
    kit.colors?.primary ? `primary ${kit.colors.primary}` : null,
    kit.colors?.secondary ? `secondary ${kit.colors.secondary}` : null,
    kit.colors?.accent ? `accent ${kit.colors.accent}` : null,
  ].filter(Boolean)

  if (colorParts.length) out.push(`Brand colors: ${colorParts.join(', ')}`)
  if (kit.fonts?.heading || kit.fonts?.body) {
    const heading = kit.fonts.heading ?? 'default'
    const body = kit.fonts.body ?? 'default'

    out.push(`Brand fonts: heading ${heading}, body ${body}`)
  }
  if (kit.logoUrl) out.push(`Logo URL: ${kit.logoUrl}`)
  if (kit.toneOfVoice?.length) out.push(`Tone of voice: ${kit.toneOfVoice.join(', ')}`)
  if (kit.visualStyle?.length) out.push(`Visual style: ${kit.visualStyle.join(', ')}`)
  if (kit.doSay?.length) out.push(`Preferred phrasing: ${kit.doSay.join(' | ')}`)
  if (kit.neverSay?.length) out.push(`NEVER say (anti-slop rules): ${kit.neverSay.join(' | ')}`)

  return out
}

function formatProductLine(product: NonNullable<BusinessContextInput['products']>[number]): string {
  const pricePart = product.price ? ` (${product.price})` : ''
  const summaryPart = product.summary ? ` — ${product.summary}` : ''

  return `${product.name}${pricePart}${summaryPart}`
}

function formatCompetitor(
  competitor: NonNullable<BusinessContextInput['competitors']>[number],
): string {
  return competitor.handle ? `${competitor.name} (@${competitor.handle})` : competitor.name
}

function formatAsset(asset: NonNullable<BusinessContextInput['assets']>[number]): string {
  return `${asset.name} (${asset.kind}): ${asset.url}`
}

export function formatBusinessContextPrompt(ctx: BusinessContextInput | null): string | null {
  if (!ctx) return null
  const lines: string[] = ['## Shared Business Context']

  if (ctx.companyName || ctx.websiteUrl) {
    const urlPart = ctx.websiteUrl ? ` (${ctx.websiteUrl})` : ''

    lines.push(`Company: ${ctx.companyName ?? 'Unnamed'}${urlPart}`)
  }
  if (ctx.timeZone) {
    lines.push(
      `Default time zone: ${ctx.timeZone} (use this for schedules, triggers, and reporting unless the user specifies another zone)`,
    )
  }
  if (ctx.tagline) lines.push(`Tagline: ${ctx.tagline}`)
  if (ctx.overview) {
    const overview =
      ctx.overview.length > MAX_OVERVIEW_CHARS
        ? `${ctx.overview.slice(0, MAX_OVERVIEW_CHARS - 3)}...`
        : ctx.overview

    lines.push(`Overview: ${overview}`)
  }
  if (ctx.icp?.audience) lines.push(`Target audience (ICP): ${ctx.icp.audience}`)
  if (ctx.icp?.painPoints?.length) {
    lines.push(`Customer pain points: ${ctx.icp.painPoints.join('; ')}`)
  }
  if (ctx.icp?.buyingTriggers?.length) {
    lines.push(`Buying triggers: ${ctx.icp.buyingTriggers.join('; ')}`)
  }
  lines.push(...brandKitLines(ctx.brandKit))

  if (ctx.products?.length) {
    lines.push(`Products / offers: ${ctx.products.slice(0, 6).map(formatProductLine).join('; ')}`)
  }
  if (ctx.assets?.length) {
    lines.push(`Brand assets: ${ctx.assets.slice(0, 8).map(formatAsset).join(' | ')}`)
  }
  if (ctx.socialHandles?.length) {
    const handles = ctx.socialHandles.map((s) => `${s.platform}:@${s.handle}`).join(', ')

    lines.push(`Connected / official handles: ${handles}`)
  }
  if (ctx.competitors?.length) {
    lines.push(`Competitors to track: ${ctx.competitors.map(formatCompetitor).join(', ')}`)
  }

  if (lines.length <= 1) return null
  const rendered = lines.join('\n')

  return rendered.length > MAX_PROMPT_CHARS
    ? `${rendered.slice(0, MAX_PROMPT_CHARS - 3)}...`
    : rendered
}

/** Loads the team's Shared Business Context for automatic injection into Bot system prompts. */
export async function loadBusinessContextBlock(teamId: string): Promise<string | null> {
  try {
    const doc = await teamBusinessContext().findOne({ teamId })

    return formatBusinessContextPrompt(doc)
  } catch {
    return null
  }
}
