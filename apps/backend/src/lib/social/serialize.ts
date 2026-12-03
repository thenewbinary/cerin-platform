import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { socialPosts } from '@/models/social-posts'

import type {
  createSocialPostSchema,
  SocialPostRecord,
  SocialPostStatus,
  updateSocialPostSchema,
} from '@/models/social-posts'

export function serializeSocialPost(post: SocialPostRecord) {
  return {
    id: post._id.toHexString(),
    teamId: post.teamId,
    dashboardId: post.dashboardId ?? null,
    channel: post.channel,
    format: post.format,
    aspectRatio: post.aspectRatio ?? null,
    title: post.title,
    body: post.body ?? null,
    mediaUrl: post.mediaUrl ?? null,
    mediaUrls: post.mediaUrls ?? [],
    assetPaths: post.assetPaths ?? [],
    durationSec: post.durationSec ?? null,
    slideCount: post.slideCount ?? null,
    tags: post.tags ?? [],
    status: post.status,
    scheduledAt: post.scheduledAt ? post.scheduledAt.toISOString() : null,
    publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
    externalPostId: post.externalPostId ?? null,
    externalUrl: post.externalUrl ?? null,
    metrics: post.metrics ?? null,
    outlierMultiplier: post.outlierMultiplier ?? null,
    approvedByUserId: post.approvedByUserId ?? null,
    approvedAt: post.approvedAt ? post.approvedAt.toISOString() : null,
    reviewNote: post.reviewNote ?? null,
    createdByUserId: post.createdByUserId ?? null,
    createdByBotId: post.createdByBotId ?? null,
    publishOutcomeUncertain: post.publishOutcomeUncertain ?? false,
    lastError: post.lastError ?? null,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
  }
}

const REVIEWED_DIRECT_FIELDS = [
  'channel',
  'format',
  'aspectRatio',
  'title',
  'body',
  'tags',
] as const

const METRICS_ONLY_FIELDS = [
  'metrics',
  'outlierMultiplier',
  'externalPostId',
  'externalUrl',
] as const

const NULLABLE_REVIEWED_FIELDS = [
  'mediaUrl',
  'mediaUrls',
  'assetPaths',
  'durationSec',
  'slideCount',
] as const

function applyPublishedTransition(
  existing: Pick<SocialPostRecord, 'status' | 'approvedByUserId'>,
  reviewedChanged: boolean,
  set: Record<string, unknown>,
  unset: Record<string, ''>,
  now: Date,
): { set: Record<string, unknown>; unset: Record<string, ''>; requireApproved: boolean } {
  const canPublish =
    (existing.status === 'scheduled' || existing.status === 'failed') &&
    Boolean(existing.approvedByUserId)

  if (!canPublish) {
    throw new AppError(
      409,
      'post_not_approved',
      'Only a human-approved scheduled or failed post can be marked published.',
    )
  }
  if (reviewedChanged) {
    throw new AppError(
      409,
      'cannot_edit_while_publishing',
      'Cannot edit reviewed post content or schedule while marking it published.',
    )
  }
  set.status = 'published'
  set.publishedAt = now
  unset.lastError = ''
  unset.publishOutcomeUncertain = ''
  unset.publishingStartedAt = ''

  return { set, unset, requireApproved: true }
}

export function buildSocialPostPatch(
  body: ReturnType<typeof updateSocialPostSchema.parse>,
  existing: Pick<SocialPostRecord, 'status' | 'approvedByUserId'>,
  now: Date,
): { set: Record<string, unknown>; unset: Record<string, ''>; requireApproved: boolean } {
  const existingStatus = existing.status
  const set: Record<string, unknown> = { updatedAt: now }
  const unset: Record<string, ''> = {}
  let reviewedChanged = false

  for (const key of REVIEWED_DIRECT_FIELDS) {
    if (body[key] !== undefined) {
      set[key] = body[key]
      reviewedChanged = true
    }
  }
  for (const key of METRICS_ONLY_FIELDS) {
    if (body[key] !== undefined) set[key] = body[key]
  }
  for (const key of NULLABLE_REVIEWED_FIELDS) {
    if (body[key] === null) {
      unset[key] = ''
      reviewedChanged = true
    } else if (body[key] !== undefined) {
      set[key] = body[key]
      reviewedChanged = true
    }
  }
  if (body.scheduledAt === null) {
    unset.scheduledAt = ''
    reviewedChanged = true
  } else if (body.scheduledAt !== undefined) {
    set.scheduledAt = new Date(body.scheduledAt)
    reviewedChanged = true
  }

  // Bots and users can mark an already human-approved scheduled/failed post as published
  // after posting via browser/computer-use, without modifying any reviewed fields.
  if (body.status === 'published' && existingStatus !== 'published') {
    return applyPublishedTransition(existing, reviewedChanged, set, unset, now)
  }

  // Editing any reviewed content/schedule field on an unpublished post ALWAYS invalidates approval.
  if (existingStatus !== 'published' && (reviewedChanged || body.status !== undefined)) {
    set.status = body.status ?? (existingStatus === 'draft' ? 'draft' : 'pending_approval')
    unset.approvedByUserId = ''
    unset.approvedAt = ''
  }

  return { set, unset, requireApproved: false }
}

export function buildNewSocialPost(
  teamId: string,
  body: ReturnType<typeof createSocialPostSchema.parse>,
  actor: { userId?: string; botId?: string },
  now: Date,
): SocialPostRecord {
  return {
    _id: new ObjectId(),
    teamId,
    ...(body.dashboardId ? { dashboardId: body.dashboardId } : {}),
    channel: body.channel,
    format: body.format,
    ...(body.aspectRatio ? { aspectRatio: body.aspectRatio } : {}),
    title: body.title,
    ...(body.body ? { body: body.body } : {}),
    ...(body.mediaUrl ? { mediaUrl: body.mediaUrl } : {}),
    ...(body.mediaUrls?.length ? { mediaUrls: body.mediaUrls } : {}),
    ...(body.assetPaths?.length ? { assetPaths: body.assetPaths } : {}),
    ...(body.durationSec ? { durationSec: body.durationSec } : {}),
    ...(body.slideCount ? { slideCount: body.slideCount } : {}),
    ...(body.tags ? { tags: body.tags } : {}),
    status: body.status,
    ...(body.scheduledAt ? { scheduledAt: new Date(body.scheduledAt) } : {}),
    ...(actor.userId ? { createdByUserId: actor.userId } : {}),
    ...(actor.botId ? { createdByBotId: actor.botId } : {}),
    createdAt: now,
    updatedAt: now,
  }
}

export const defaultSocialPostStore = {
  listPosts: (
    teamId: string,
    filter: { status?: string; channel?: string; limit: number },
  ): Promise<SocialPostRecord[]> => {
    const query: Record<string, unknown> = { teamId }

    if (filter.status) query.status = filter.status
    if (filter.channel) query.channel = filter.channel

    return socialPosts()
      .find(query)
      .sort({ scheduledAt: 1, createdAt: -1 })
      .limit(filter.limit)
      .toArray()
  },
  /** Queries calendar items & top published performers independently so drafts never crowd them out. */
  loadSyncPosts: async (teamId: string): Promise<SocialPostRecord[]> => {
    const [scheduledAndRecent, topPublished] = await Promise.all([
      socialPosts().find({ teamId }).sort({ scheduledAt: -1, createdAt: -1 }).limit(60).toArray(),
      socialPosts()
        .find({ teamId, status: 'published' })
        .sort({ outlierMultiplier: -1, 'metrics.views': -1, publishedAt: -1 })
        .limit(12)
        .toArray(),
    ])
    const byId = new Map<string, SocialPostRecord>()

    for (const post of [...scheduledAndRecent, ...topPublished]) {
      byId.set(post._id.toHexString(), post)
    }

    return [...byId.values()]
  },
  findPost: (teamId: string, postId: ObjectId): Promise<SocialPostRecord | null> =>
    socialPosts().findOne({ _id: postId, teamId }),
  insertPost: async (record: SocialPostRecord): Promise<void> => {
    await socialPosts().insertOne(record)
  },
  updatePostWithStatuses: async (
    teamId: string,
    postId: ObjectId,
    allowedStatuses: SocialPostStatus[],
    set: Record<string, unknown>,
    unset?: Record<string, ''>,
    opts?: { requireApproved?: boolean },
  ): Promise<SocialPostRecord | null> => {
    const update: Record<string, unknown> = { $set: set }

    if (unset && Object.keys(unset).length > 0) update.$unset = unset
    const filter: Record<string, unknown> = {
      _id: postId,
      teamId,
      status: { $in: allowedStatuses },
    }

    if (opts?.requireApproved) filter.approvedByUserId = { $type: 'string', $ne: '' }
    const res = await socialPosts().findOneAndUpdate(filter, update, { returnDocument: 'after' })

    return res ?? null
  },
  deletePost: async (
    teamId: string,
    postId: ObjectId,
    opts?: { unapprovedDraftOnly?: boolean },
  ): Promise<boolean> => {
    const filter: Record<string, unknown> = opts?.unapprovedDraftOnly
      ? {
          _id: postId,
          teamId,
          status: { $in: ['draft', 'pending_approval'] },
          $or: [{ approvedByUserId: { $exists: false } }, { approvedByUserId: '' }],
        }
      : {
          _id: postId,
          teamId,
          status: { $nin: ['publishing', 'published'] },
        }
    const res = await socialPosts().deleteOne(filter)

    return res.deletedCount > 0
  },
}
