import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { executeApprovedSocialPublish, finalizeClaimedPublish } from '@/lib/social/publisher'
import { serializeSocialPost } from '@/lib/social/serialize'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'
import { approveSocialPostSchema, rejectSocialPostSchema } from '@/models/social-posts'

import type { DashboardViewer } from '@/lib/dashboards/visibility'
import type { PublishClaimDeps, SocialPublisher } from '@/lib/social/publisher'
import type { defaultSocialPostStore } from '@/lib/social/serialize'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { SocialPostStatus } from '@/models/social-posts'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'
import type { Hono } from 'hono'

export type SocialRouteVariables = TeamAuthVariables & ConversationTeamAuthVariables

const POST_NOT_FOUND = 'Social post not found.'
const APPROVABLE_STATUSES: SocialPostStatus[] = ['draft', 'pending_approval', 'scheduled', 'failed']

function assertHuman(c: {
  get: (key: 'conversationAgent' | 'agentRun' | 'cliToken' | 'userId') => unknown
}): string {
  const userId = c.get('userId') as string | undefined

  if (c.get('conversationAgent') || c.get('agentRun') || c.get('cliToken') || !userId) {
    throw new AppError(
      403,
      'human_approval_required',
      'Only an authenticated human team member can approve, reject, publish, or delete social posts.',
    )
  }

  return userId
}

export function registerSocialReviewRoutes(
  routes: Hono<{ Variables: SocialRouteVariables }>,
  deps: {
    store: typeof defaultSocialPostStore
    claimDeps: Omit<PublishClaimDeps, 'publisher'>
    publisher: SocialPublisher
    getNow: () => Date
    syncSilently: (
      teamId: string,
      actor: { viewer: DashboardViewer; botId?: string; dashboardId?: string },
    ) => Promise<void>
  },
) {
  const { store, claimDeps, publisher, getNow, syncSilently } = deps

  routes.post(
    '/posts/:postId/approve',
    requireTeamRole('EDITOR', 'ADMINISTRATOR'),
    zv('json', approveSocialPostSchema),
    async (c) => {
      const userId = assertHuman(c)
      const teamId = c.get('teamId')
      const postId = parseObjectId(c.req.param('postId'), 'postId')
      const existing = await store.findPost(teamId, postId)

      if (!existing) throw new AppError(404, 'not_found', POST_NOT_FOUND)

      const body = c.req.valid('json')
      const now = getNow()
      const scheduledAt = body.scheduledAt
        ? new Date(body.scheduledAt)
        : (existing.scheduledAt ?? now)
      let finalPost

      if (body.publishNow && claimDeps.claimOnApprove) {
        const claimed = await claimDeps.claimOnApprove(teamId, postId, {
          userId,
          scheduledAt,
          now,
          idempotencyKey: randomUUID(),
        })

        if (!claimed) {
          throw new AppError(
            409,
            'already_published',
            'Post is already publishing, published, or uncertain.',
          )
        }
        finalPost = (
          await finalizeClaimedPublish(claimed, { ...claimDeps, publisher, now: getNow })
        ).post
      } else {
        const approved = await store.updatePostWithStatuses(
          teamId,
          postId,
          APPROVABLE_STATUSES,
          {
            status: 'scheduled',
            scheduledAt,
            approvedByUserId: userId,
            approvedAt: now,
            updatedAt: now,
          },
          { reviewNote: '', lastError: '' },
        )

        if (!approved) {
          throw new AppError(409, 'already_published', 'Post is already publishing or published.')
        }
        finalPost = body.publishNow
          ? (
              await executeApprovedSocialPublish(teamId, postId, {
                ...claimDeps,
                publisher,
                now: getNow,
              })
            ).post
          : approved
      }

      await syncSilently(teamId, {
        viewer: { userId, role: c.get('teamRole') },
        dashboardId: finalPost.dashboardId,
      })

      return c.json({ post: serializeSocialPost(finalPost) })
    },
  )

  routes.post(
    '/posts/:postId/reject',
    requireTeamRole('EDITOR', 'ADMINISTRATOR'),
    zv('json', rejectSocialPostSchema),
    async (c) => {
      const userId = assertHuman(c)
      const teamId = c.get('teamId')
      const postId = parseObjectId(c.req.param('postId'), 'postId')
      const existing = await store.findPost(teamId, postId)

      if (!existing) throw new AppError(404, 'not_found', POST_NOT_FOUND)

      const body = c.req.valid('json')
      const rejected = await store.updatePostWithStatuses(
        teamId,
        postId,
        APPROVABLE_STATUSES,
        {
          status: 'draft',
          ...(body.reviewNote ? { reviewNote: body.reviewNote } : {}),
          updatedAt: getNow(),
        },
        { approvedByUserId: '', approvedAt: '' },
      )

      if (!rejected) {
        throw new AppError(
          409,
          'already_published',
          'Cannot reject a post that is publishing or published.',
        )
      }

      await syncSilently(teamId, {
        viewer: { userId, role: c.get('teamRole') },
        dashboardId: rejected.dashboardId,
      })

      return c.json({ post: serializeSocialPost(rejected) })
    },
  )

  routes.post('/posts/:postId/publish', requireTeamRole('EDITOR', 'ADMINISTRATOR'), async (c) => {
    const userId = assertHuman(c)
    const teamId = c.get('teamId')
    const postId = parseObjectId(c.req.param('postId'), 'postId')
    const result = await executeApprovedSocialPublish(teamId, postId, {
      ...claimDeps,
      publisher,
      now: getNow,
    })

    await syncSilently(teamId, {
      viewer: { userId, role: c.get('teamRole') },
      dashboardId: result.post.dashboardId,
    })

    return c.json({ post: serializeSocialPost(result.post), published: result.published })
  })

  routes.delete('/posts/:postId', requireTeamRole('EDITOR', 'ADMINISTRATOR'), async (c) => {
    const isMachine = Boolean(c.get('conversationAgent') || c.get('agentRun') || c.get('cliToken'))
    const userId = isMachine ? c.get('userId') : assertHuman(c)
    const teamId = c.get('teamId')
    const postId = parseObjectId(c.req.param('postId'), 'postId')
    const deleted = await store.deletePost(
      teamId,
      postId,
      isMachine ? { unapprovedDraftOnly: true } : undefined,
    )

    if (!deleted) {
      if (isMachine && (await store.findPost(teamId, postId))) {
        throw new AppError(
          403,
          'human_approval_required',
          'Only an authenticated human team member can delete approved, scheduled, or published social posts.',
        )
      }
      throw new AppError(
        404,
        'not_found',
        'Social post not found or cannot be deleted once published.',
      )
    }

    await syncSilently(teamId, {
      viewer: { userId, role: c.get('teamRole') },
      botId: c.get('conversationAgent')?.sessionId,
    })

    return c.json({ deleted: true })
  })
}
