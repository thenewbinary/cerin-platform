import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { projectSocialPostsToPanels, syncTeamSocialDashboard } from '@/lib/social/dashboard-sync'
import { defaultPublishClaimDeps, unconfiguredSocialPublisher } from '@/lib/social/publisher'
import {
  buildNewSocialPost,
  buildSocialPostPatch,
  defaultSocialPostStore,
  serializeSocialPost,
} from '@/lib/social/serialize'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'
import {
  createSocialPostSchema,
  socialChannelSchema,
  socialPostStatusSchema,
  updateSocialPostSchema,
} from '@/models/social-posts'
import { registerSocialReviewRoutes } from '@/routes/social-posts-review'

import type { DashboardViewer } from '@/lib/dashboards/visibility'
import type { PublishClaimDeps, SocialPublisher } from '@/lib/social/publisher'
import type { SocialRouteVariables } from '@/routes/social-posts-review'

const POST_NOT_FOUND = 'Social post not found.'

export type SocialPostsDeps = Partial<typeof defaultSocialPostStore> & {
  syncDashboard?: typeof syncTeamSocialDashboard
  publisher?: SocialPublisher
  claimDeps?: Omit<PublishClaimDeps, 'publisher'>
  now?: () => Date
}

export function createSocialPostsRoutes(overrides: SocialPostsDeps = {}) {
  const getNow = overrides.now ?? (() => new Date())
  const store = { ...defaultSocialPostStore, ...overrides }
  const syncDashboard = overrides.syncDashboard ?? syncTeamSocialDashboard
  const publisher = overrides.publisher ?? unconfiguredSocialPublisher
  const claimDeps = overrides.claimDeps ?? defaultPublishClaimDeps
  const routes = new Hono<{ Variables: SocialRouteVariables }>()

  async function syncSilently(
    teamId: string,
    actor: { viewer: DashboardViewer; botId?: string; dashboardId?: string },
  ) {
    const syncPosts = await store.loadSyncPosts(teamId)

    await syncDashboard(teamId, syncPosts, actor).catch(() => null)
  }

  routes.get('/posts', async (c) => {
    const teamId = c.get('teamId')
    const rawStatus = c.req.query('status')
    const rawChannel = c.req.query('channel')
    const status = rawStatus ? socialPostStatusSchema.safeParse(rawStatus) : null
    const channel = rawChannel ? socialChannelSchema.safeParse(rawChannel) : null

    if (status && !status.success)
      throw new AppError(400, 'invalid_status', 'Invalid post status filter.')
    if (channel && !channel.success)
      throw new AppError(400, 'invalid_channel', 'Invalid channel filter.')

    const rawLimit = Number(c.req.query('limit') ?? 100)
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 200)) : 100
    const posts = await store.listPosts(teamId, {
      status: status?.data,
      channel: channel?.data,
      limit,
    })
    const { summary } = projectSocialPostsToPanels(posts)

    return c.json({ posts: posts.map(serializeSocialPost), summary })
  })

  routes.post(
    '/posts',
    requireTeamRole('EDITOR', 'ADMINISTRATOR'),
    zv('json', createSocialPostSchema),
    async (c) => {
      const teamId = c.get('teamId')
      const body = c.req.valid('json')
      const convAgent = c.get('conversationAgent')
      const createdByBotId = body.createdByBotId ?? convAgent?.sessionId
      const userId = convAgent ? undefined : c.get('userId')
      const record = buildNewSocialPost(teamId, body, { userId, botId: createdByBotId }, getNow())

      await store.insertPost(record)
      await syncSilently(teamId, {
        viewer: { userId: c.get('userId'), role: c.get('teamRole') },
        botId: createdByBotId,
        dashboardId: record.dashboardId,
      })

      return c.json({ post: serializeSocialPost(record) }, 201)
    },
  )

  routes.patch(
    '/posts/:postId',
    requireTeamRole('EDITOR', 'ADMINISTRATOR'),
    zv('json', updateSocialPostSchema),
    async (c) => {
      const teamId = c.get('teamId')
      const postId = parseObjectId(c.req.param('postId'), 'postId')
      const existing = await store.findPost(teamId, postId)

      if (!existing) throw new AppError(404, 'not_found', POST_NOT_FOUND)
      if (existing.status === 'publishing') {
        throw new AppError(409, 'post_publishing', 'Cannot edit a post while it is publishing.')
      }

      const { set, unset, requireApproved } = buildSocialPostPatch(
        c.req.valid('json'),
        existing,
        getNow(),
      )
      // Guard the atomic write with the exact status used to build the patch so a concurrent
      // transition (e.g. scheduled -> published or approval revoked) can never slip through.
      const updated = await store.updatePostWithStatuses(
        teamId,
        postId,
        [existing.status],
        set,
        unset,
        requireApproved ? { requireApproved: true } : undefined,
      )

      if (!updated)
        throw new AppError(409, 'post_state_changed', 'Post state changed concurrently.')

      await syncSilently(teamId, {
        viewer: { userId: c.get('userId'), role: c.get('teamRole') },
        botId: c.get('conversationAgent')?.sessionId,
        dashboardId: updated.dashboardId,
      })

      return c.json({ post: serializeSocialPost(updated) })
    },
  )

  registerSocialReviewRoutes(routes, { store, claimDeps, publisher, getNow, syncSilently })

  routes.post('/sync-dashboard', requireTeamRole('EDITOR', 'ADMINISTRATOR'), async (c) => {
    const teamId = c.get('teamId')
    const syncPosts = await store.loadSyncPosts(teamId)
    const result = await syncDashboard(teamId, syncPosts, {
      viewer: { userId: c.get('userId'), role: c.get('teamRole') },
      botId: c.get('conversationAgent')?.sessionId,
    })

    return c.json(result)
  })

  return routes
}

export const socialPostsRoutes = createSocialPostsRoutes()
