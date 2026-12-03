import { randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'
import { syncTeamSocialDashboard } from '@/lib/social/dashboard-sync'
import {
  defaultPublishClaimDeps,
  finalizeClaimedPublish,
  unconfiguredSocialPublisher,
} from '@/lib/social/publisher'
import { defaultSocialPostStore } from '@/lib/social/serialize'
import { socialPosts } from '@/models/social-posts'

import type { PublishClaimDeps, SocialPublisher } from '@/lib/social/publisher'
import type { SocialPostRecord } from '@/models/social-posts'

export type DueWorkerDeps = {
  claimNextDue: (now: Date, idempotencyKey: string) => Promise<SocialPostRecord | null>
  recoverStale?: (cutoff: Date, now: Date) => Promise<number>
  markPublished: PublishClaimDeps['markPublished']
  markFailed: PublishClaimDeps['markFailed']
  rollbackScheduled: PublishClaimDeps['rollbackScheduled']
  publisher: SocialPublisher
  onTeamChanged?: (teamId: string) => Promise<void>
  staleAfterMs?: number
  maxPerTick?: number
  now?: () => Date
}

export const defaultDueWorkerDeps: Omit<DueWorkerDeps, 'publisher'> = {
  claimNextDue: async (now, idempotencyKey) => {
    const claimed = await socialPosts().findOneAndUpdate(
      {
        status: 'scheduled',
        scheduledAt: { $lte: now },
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
      { sort: { scheduledAt: 1 }, returnDocument: 'after' },
    )

    return claimed ?? null
  },
  recoverStale: async (cutoff, now) => {
    const res = await socialPosts().updateMany(
      {
        status: 'publishing',
        $or: [
          { publishingStartedAt: { $lte: cutoff } },
          { publishingStartedAt: { $exists: false } },
        ],
      },
      {
        $set: {
          status: 'failed',
          publishOutcomeUncertain: true,
          lastError: 'Publishing attempt was interrupted; reconcile externally before retrying.',
          updatedAt: now,
        },
        $unset: { publishingStartedAt: '' },
      },
    )

    return res.modifiedCount
  },
  markPublished: defaultPublishClaimDeps.markPublished,
  markFailed: defaultPublishClaimDeps.markFailed,
  rollbackScheduled: defaultPublishClaimDeps.rollbackScheduled,
  onTeamChanged: async (teamId) => {
    const posts = await defaultSocialPostStore.loadSyncPosts(teamId)

    await syncTeamSocialDashboard(teamId, posts, { viewer: null })
  },
}

/** Multi-replica-safe sweep: recovers stranded attempts and publishes due approved posts. */
export async function processDueSocialPosts(
  deps: DueWorkerDeps,
): Promise<{ recovered: number; claimed: number; published: number; failed: number }> {
  const limit = Math.max(1, Math.min(deps.maxPerTick ?? 20, 100))
  const getNow = deps.now ?? (() => new Date())
  const staleMs = deps.staleAfterMs ?? 5 * 60_000
  const now = getNow()
  const recovered = deps.recoverStale
    ? await deps.recoverStale(new Date(now.getTime() - staleMs), now)
    : 0
  let claimed = 0
  let published = 0
  let failed = 0
  const touchedTeams = new Set<string>()

  for (let i = 0; i < limit; i += 1) {
    const post = await deps.claimNextDue(getNow(), randomUUID())

    if (!post) break
    claimed += 1
    touchedTeams.add(post.teamId)

    try {
      const outcome = await finalizeClaimedPublish(post, deps)

      if (outcome.published) published += 1
      else failed += 1
    } catch {
      failed += 1
    }
  }

  if (deps.onTeamChanged) {
    for (const teamId of touchedTeams) {
      await deps.onTeamChanged(teamId).catch(() => null)
    }
  }

  return { recovered, claimed, published, failed }
}

/** Registers the periodic background social-post sweep in the backend lifecycle. */
export function startSocialPublishWorker(
  publisher: SocialPublisher = unconfiguredSocialPublisher,
  intervalMs = 60_000,
): () => void {
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void processDueSocialPosts({ ...defaultDueWorkerDeps, publisher })
      .catch((err: unknown) => {
        logError('social.publish_worker.tick_failed', err)
      })
      .finally(() => {
        running = false
      })
  }, intervalMs)

  timer.unref()

  return () => clearInterval(timer)
}
