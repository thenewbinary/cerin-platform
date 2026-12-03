import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { socialPosts } from '@/models/social-posts'

import type { SocialPostRecord } from '@/models/social-posts'
import type { ObjectId } from 'mongodb'

export type PublishResult = {
  externalPostId: string
  externalUrl?: string
}

export type SocialPublisher = {
  publish: (post: SocialPostRecord, idempotencyKey: string) => Promise<PublishResult>
}

export const unconfiguredSocialPublisher: SocialPublisher = {
  publish: () =>
    Promise.reject(
      new AppError(
        503,
        'social_publisher_not_configured',
        'No social publishing adapter is connected for this channel yet. Connect a channel or Composio social toolkit first.',
      ),
    ),
}

export type PublishClaimDeps = {
  claimPost: (
    teamId: string,
    postId: ObjectId,
    now: Date,
    idempotencyKey: string,
  ) => Promise<SocialPostRecord | null>
  claimOnApprove?: (
    teamId: string,
    postId: ObjectId,
    opts: { userId: string; scheduledAt: Date; now: Date; idempotencyKey: string },
  ) => Promise<SocialPostRecord | null>
  rollbackScheduled: (
    teamId: string,
    postId: ObjectId,
    now: Date,
  ) => Promise<SocialPostRecord | null>
  markPublished: (
    teamId: string,
    postId: ObjectId,
    result: PublishResult,
    now: Date,
  ) => Promise<SocialPostRecord | null>
  markFailed: (
    teamId: string,
    postId: ObjectId,
    errorMessage: string,
    now: Date,
    uncertain?: boolean,
  ) => Promise<SocialPostRecord | null>
  publisher: SocialPublisher
  now?: () => Date
}

export const defaultPublishClaimDeps: Omit<PublishClaimDeps, 'publisher'> = {
  claimPost: async (teamId, postId, now, idempotencyKey) => {
    const claimed = await socialPosts().findOneAndUpdate(
      {
        _id: postId,
        teamId,
        status: { $in: ['scheduled', 'failed'] },
        approvedByUserId: { $type: 'string', $ne: '' },
        publishOutcomeUncertain: { $ne: true },
      },
      {
        $set: {
          status: 'publishing',
          publishingStartedAt: now,
          publishIdempotencyKey: idempotencyKey,
          updatedAt: now,
        },
        $unset: { lastError: '' },
      },
      { returnDocument: 'after' },
    )

    return claimed ?? null
  },
  claimOnApprove: async (teamId, postId, { userId, scheduledAt, now, idempotencyKey }) => {
    const claimed = await socialPosts().findOneAndUpdate(
      {
        _id: postId,
        teamId,
        status: { $in: ['draft', 'pending_approval', 'scheduled', 'failed'] },
        publishOutcomeUncertain: { $ne: true },
      },
      {
        $set: {
          status: 'publishing',
          scheduledAt,
          approvedByUserId: userId,
          approvedAt: now,
          publishingStartedAt: now,
          publishIdempotencyKey: idempotencyKey,
          updatedAt: now,
        },
        $unset: { reviewNote: '', lastError: '' },
      },
      { returnDocument: 'after' },
    )

    return claimed ?? null
  },
  rollbackScheduled: async (teamId, postId, now) => {
    const rolled = await socialPosts().findOneAndUpdate(
      { _id: postId, teamId, status: 'publishing' },
      { $set: { status: 'scheduled', updatedAt: now }, $unset: { publishingStartedAt: '' } },
      { returnDocument: 'after' },
    )

    return rolled ?? null
  },
  markPublished: async (teamId, postId, result, now) => {
    const updated = await socialPosts().findOneAndUpdate(
      { _id: postId, teamId, status: 'publishing' },
      {
        $set: {
          status: 'published',
          publishedAt: now,
          externalPostId: result.externalPostId,
          ...(result.externalUrl ? { externalUrl: result.externalUrl } : {}),
          updatedAt: now,
        },
        $unset: { lastError: '', publishingStartedAt: '', publishOutcomeUncertain: '' },
      },
      { returnDocument: 'after' },
    )

    return updated ?? null
  },
  markFailed: async (teamId, postId, errorMessage, now, uncertain = false) => {
    const updated = await socialPosts().findOneAndUpdate(
      { _id: postId, teamId, status: 'publishing' },
      {
        $set: {
          status: 'failed',
          lastError: errorMessage.slice(0, 500),
          ...(uncertain ? { publishOutcomeUncertain: true } : {}),
          updatedAt: now,
        },
        $unset: { publishingStartedAt: '' },
      },
      { returnDocument: 'after' },
    )

    return updated ?? null
  },
}

/** Finalizes an already-claimed `publishing` post without conflating provider vs DB errors. */
export async function finalizeClaimedPublish(
  claimed: SocialPostRecord,
  deps: Pick<
    PublishClaimDeps,
    'publisher' | 'markPublished' | 'markFailed' | 'rollbackScheduled' | 'now'
  >,
): Promise<{ post: SocialPostRecord; published: boolean }> {
  const getNow = deps.now ?? (() => new Date())
  const idempotencyKey = claimed.publishIdempotencyKey ?? randomUUID()
  let result: PublishResult

  try {
    result = await deps.publisher.publish(claimed, idempotencyKey)
  } catch (err) {
    if (err instanceof AppError && err.status === 503) {
      await deps.rollbackScheduled(claimed.teamId, claimed._id, getNow()).catch(() => null)
      throw err
    }
    const message = err instanceof Error ? err.message : 'Publishing failed'
    const failed = await deps
      .markFailed(claimed.teamId, claimed._id, message, getNow(), false)
      .catch(() => null)

    return {
      post: failed ?? { ...claimed, status: 'failed', lastError: message },
      published: false,
    }
  }

  // External publish succeeded: NEVER downgrade to a retryable `failed` state.
  try {
    const finished = await deps.markPublished(claimed.teamId, claimed._id, result, getNow())

    if (!finished) throw new Error('Published post record could not be finalized.')

    return { post: finished, published: true }
  } catch (err) {
    const message = `Published externally (${result.externalPostId}) but failed to save status: ${err instanceof Error ? err.message : 'db error'}`

    await deps.markFailed(claimed.teamId, claimed._id, message, getNow(), true).catch(() => null)
    throw new AppError(500, 'publish_finalization_uncertain', message)
  }
}

export async function executeApprovedSocialPublish(
  teamId: string,
  postId: ObjectId,
  deps: PublishClaimDeps,
): Promise<{ post: SocialPostRecord; published: boolean }> {
  const getNow = deps.now ?? (() => new Date())
  const claimed = await deps.claimPost(teamId, postId, getNow(), randomUUID())

  if (!claimed) {
    throw new AppError(
      409,
      'post_not_publishable',
      'Post must be approved, reconciled, and in scheduled or failed state (not already publishing).',
    )
  }

  return finalizeClaimedPublish(claimed, deps)
}
