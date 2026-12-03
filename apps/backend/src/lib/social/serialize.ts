import { ObjectId } from 'mongodb'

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

const NULLABLE_REVIEWED_FIELDS = ['mediaUrl', 'durationSec', 'slideCount'] as const

export function buildSocialPostPatch(
  body: ReturnType<typeof updateSocialPostSchema.parse>,
  existingStatus: SocialPostStatus,
  now: Date,
): { set: Record<string, unknown>; unset: Record<string, ''> } {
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

  // Editing any reviewed content/schedule field on an unpublished post ALWAYS invalidates approval.
  if (existingStatus !== 'published' && (reviewedChanged || body.status !== undefined)) {
    set.status = body.status ?? (existingStatus === 'draft' ? 'draft' : 'pending_approval')
    unset.approvedByUserId = ''
    unset.approvedAt = ''
  }

  return { set, unset }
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
  ): Promise<SocialPostRecord | null> => {
    const update: Record<string, unknown> = { $set: set }

    if (unset && Object.keys(unset).length > 0) update.$unset = unset
    const res = await socialPosts().findOneAndUpdate(
      { _id: postId, teamId, status: { $in: allowedStatuses } },
      update,
      { returnDocument: 'after' },
    )

    return res ?? null
  },
  deletePost: async (teamId: string, postId: ObjectId): Promise<boolean> => {
    const res = await socialPosts().deleteOne({
      _id: postId,
      teamId,
      status: { $nin: ['publishing', 'published'] },
    })

    return res.deletedCount > 0
  },
}
