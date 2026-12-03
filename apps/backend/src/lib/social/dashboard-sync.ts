import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { canEditDashboard } from '@/lib/dashboards/visibility'
import { cerinDashboards, dashboardPanels, dashboardPanelSnapshots } from '@/models'

import type { DashboardViewer } from '@/lib/dashboards/visibility'
import type { DashboardPanelOutput, DashboardPanelSnapshot } from '@/models'
import type { SocialPostRecord } from '@/models/social-posts'

type DashboardFeedItem = Extract<DashboardPanelOutput, { kind: 'feed' }>['items'][number]

export type SocialSummaryStats = {
  totalPosts: number
  draft: number
  pendingApproval: number
  scheduled: number
  published: number
  failed: number
  totalViews: number
  totalSaves: number
  avgSaveRatePct: number | null
  topOutlierMultiplier: number | null
}

function compactMetricMap(post: SocialPostRecord): Record<string, number> | undefined {
  if (!post.metrics) return undefined
  const entries = Object.entries(post.metrics).filter(
    ([, val]) => typeof val === 'number' && Number.isFinite(val),
  ) as [string, number][]

  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function toFeedItem(post: SocialPostRecord): DashboardFeedItem {
  const coverMediaUrl = post.mediaUrl ?? post.mediaUrls?.[0]
  const slideCount =
    post.slideCount ??
    (post.mediaUrls && post.mediaUrls.length > 1 ? post.mediaUrls.length : undefined)

  return {
    id: post._id.toHexString(),
    title: post.title,
    ...(post.body ? { summary: post.body.slice(0, 320) } : {}),
    channel: post.channel,
    status: post.status,
    ...(post.scheduledAt ? { scheduledAt: post.scheduledAt.toISOString() } : {}),
    ...(post.publishedAt ? { publishedAt: post.publishedAt.toISOString() } : {}),
    ...(post.externalUrl ? { url: post.externalUrl } : {}),
    ...(coverMediaUrl ? { mediaUrl: coverMediaUrl } : {}),
    ...(post.tags?.length ? { tags: post.tags } : {}),
    format: post.format,
    ...(post.aspectRatio ? { aspectRatio: post.aspectRatio } : {}),
    ...(post.durationSec ? { durationSec: post.durationSec } : {}),
    ...(slideCount ? { slideCount } : {}),
    ...(post.outlierMultiplier !== undefined ? { outlierMultiplier: post.outlierMultiplier } : {}),
    ...(compactMetricMap(post) ? { metrics: compactMetricMap(post) } : {}),
  }
}

export function summarizeSocialPosts(posts: SocialPostRecord[]): SocialSummaryStats {
  let draft = 0
  let pendingApproval = 0
  let scheduled = 0
  let published = 0
  let failed = 0
  let totalViews = 0
  let totalSaves = 0
  let topOutlierMultiplier: number | null = null

  for (const post of posts) {
    if (post.status === 'draft') draft += 1
    else if (post.status === 'pending_approval') pendingApproval += 1
    else if (post.status === 'scheduled' || post.status === 'publishing') scheduled += 1
    else if (post.status === 'published') published += 1
    else if (post.status === 'failed') failed += 1

    if (post.metrics?.views) totalViews += post.metrics.views
    if (post.metrics?.saves) totalSaves += post.metrics.saves
    if (
      post.outlierMultiplier !== undefined &&
      (topOutlierMultiplier === null || post.outlierMultiplier > topOutlierMultiplier)
    ) {
      topOutlierMultiplier = post.outlierMultiplier
    }
  }

  const avgSaveRatePct = totalViews > 0 ? Math.round((totalSaves / totalViews) * 1000) / 10 : null

  return {
    totalPosts: posts.length,
    draft,
    pendingApproval,
    scheduled,
    published,
    failed,
    totalViews,
    totalSaves,
    avgSaveRatePct,
    topOutlierMultiplier,
  }
}

export function projectSocialPostsToPanels(posts: SocialPostRecord[]): {
  calendar: DashboardPanelOutput
  media: DashboardPanelOutput
  summary: SocialSummaryStats
} {
  const calendarItems = [...posts]
    .sort((a, b) => {
      const aTime = (a.scheduledAt ?? a.publishedAt ?? a.createdAt).getTime()
      const bTime = (b.scheduledAt ?? b.publishedAt ?? b.createdAt).getTime()

      return aTime - bTime
    })
    .slice(0, 60)
    .map(toFeedItem)

  const mediaItems = posts
    .filter((post) => post.status === 'published')
    .sort((a, b) => {
      const multDiff = (b.outlierMultiplier ?? 0) - (a.outlierMultiplier ?? 0)

      if (multDiff !== 0) return multDiff

      return (b.metrics?.views ?? 0) - (a.metrics?.views ?? 0)
    })
    .slice(0, 12)
    .map(toFeedItem)

  return {
    calendar: {
      kind: 'feed',
      title: 'Content Calendar',
      view: 'calendar',
      items: calendarItems,
    },
    media: {
      kind: 'feed',
      title: 'Best Performing Videos & Top Posts',
      view: 'media',
      items: mediaItems,
    },
    summary: summarizeSocialPosts(posts),
  }
}

/**
 * Projects a team's live `social_posts` into the team's Social Command Center
 * calendar & media agent panels so Desktop Social Studio updates immediately.
 */
export async function syncTeamSocialDashboard(
  teamId: string,
  posts: SocialPostRecord[],
  actor: { viewer: DashboardViewer | null; botId?: string; dashboardId?: string },
): Promise<{ updatedPanels: number }> {
  if (!ObjectId.isValid(teamId)) return { updatedPanels: 0 }
  const teamOid = new ObjectId(teamId)
  const dashFilter =
    actor.dashboardId && ObjectId.isValid(actor.dashboardId)
      ? { _id: new ObjectId(actor.dashboardId), teamId: teamOid, archivedAt: null }
      : { teamId: teamOid, archivedAt: null }
  const candidates = await cerinDashboards()
    .find(dashFilter)
    .sort({ updatedAt: -1 })
    .limit(10)
    .toArray()
  // Enforce personal-dashboard ownership: background workers only touch team dashboards.
  const dashboards = candidates.filter((d) =>
    actor.viewer ? canEditDashboard(d, actor.viewer) : d.visibility === 'team',
  )

  if (dashboards.length === 0) return { updatedPanels: 0 }

  const dashboardIds = dashboards.map((d) => d._id)
  const panels = await dashboardPanels()
    .find({
      teamId: teamOid,
      dashboardId: { $in: dashboardIds },
      kind: 'feed',
      sourceMode: 'agent',
    })
    .toArray()

  if (panels.length === 0) return { updatedPanels: 0 }

  const projected = projectSocialPostsToPanels(posts)
  const now = new Date()
  let updatedPanels = 0

  for (const panel of panels) {
    const titleLower = panel.title.toLowerCase()
    const isCalendar = titleLower.includes('calendar')
    const isMedia = titleLower.includes('best performing') || titleLower.includes('top post')

    if (!isCalendar && !isMedia) continue

    const output = isCalendar ? projected.calendar : projected.media
    const snapshotId = new ObjectId()
    const codeHash = createHash('sha256')
      .update(`social-sync:${panel._id.toHexString()}`)
      .digest('hex')
    const snapshot: DashboardPanelSnapshot = {
      _id: snapshotId,
      panelId: panel._id,
      dashboardId: panel.dashboardId,
      teamId: teamOid,
      scriptVersion: panel.scriptVersion,
      codeHash,
      params: {},
      paramsHash: 'social-sync',
      requestedAt: now,
      executedAt: now,
      finishedAt: now,
      status: 'complete',
      output,
      provenance: {
        source: 'agent',
        ...(actor.viewer?.userId ? { reportedByUserId: actor.viewer.userId } : {}),
        ...(actor.botId ? { reportedByBotId: actor.botId } : {}),
        note: 'Synced from Social Publishing Engine',
      },
      durationMs: 0,
      expiresAt: new Date(now.getTime() + config.dashboards.snapshotTtlDays * 24 * 60 * 60 * 1000),
      createdAt: now,
    }

    await dashboardPanelSnapshots().insertOne(snapshot)
    await dashboardPanels().updateOne(
      { _id: panel._id, teamId: teamOid },
      { $set: { updatedAt: now } },
    )
    updatedPanels += 1
  }

  return { updatedPanels }
}
