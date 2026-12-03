import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { canEditDashboard } from '@/lib/dashboards/visibility'
import { AppError } from '@/lib/errors'
import { projectSocialPostsToPanels } from '@/lib/social/dashboard-sync'
import { processDueSocialPosts } from '@/lib/social/worker'
import { createSocialPostsRoutes } from '@/routes/social-posts'

import type { PublishClaimDeps, SocialPublisher } from '@/lib/social/publisher'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { SocialPostRecord } from '@/models/social-posts'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'

function createHarness(
  opts: {
    role?: 'VIEWER' | 'EDITOR' | 'ADMINISTRATOR'
    asBot?: boolean
    asAgentRun?: boolean
    asCliToken?: boolean
    publisher?: SocialPublisher
    failMarkPublished?: () => boolean
  } = {},
) {
  const store = new Map<string, SocialPostRecord>()
  const syncCalls: { teamId: string; count: number }[] = []

  const claimDeps: Omit<PublishClaimDeps, 'publisher'> = {
    claimPost: (teamId, postId, now, idempotencyKey) => {
      const existing = store.get(postId.toHexString())

      if (
        existing?.teamId !== teamId ||
        !['scheduled', 'failed'].includes(existing.status) ||
        !existing.approvedByUserId ||
        existing.publishOutcomeUncertain
      ) {
        return Promise.resolve(null)
      }
      const next: SocialPostRecord = {
        ...existing,
        status: 'publishing',
        publishingStartedAt: now,
        publishIdempotencyKey: idempotencyKey,
        updatedAt: now,
      }

      delete next.lastError
      store.set(postId.toHexString(), next)

      return Promise.resolve(next)
    },
    claimOnApprove: (teamId, postId, { userId, scheduledAt, now, idempotencyKey }) => {
      const existing = store.get(postId.toHexString())

      if (
        existing?.teamId !== teamId ||
        !['draft', 'pending_approval', 'scheduled', 'failed'].includes(existing.status) ||
        existing.publishOutcomeUncertain
      ) {
        return Promise.resolve(null)
      }
      const next: SocialPostRecord = {
        ...existing,
        status: 'publishing',
        scheduledAt,
        approvedByUserId: userId,
        approvedAt: now,
        publishingStartedAt: now,
        publishIdempotencyKey: idempotencyKey,
        updatedAt: now,
      }

      store.set(postId.toHexString(), next)

      return Promise.resolve(next)
    },
    rollbackScheduled: (teamId, postId, now) => {
      const existing = store.get(postId.toHexString())

      if (existing?.teamId !== teamId || existing.status !== 'publishing')
        return Promise.resolve(null)
      const next: SocialPostRecord = { ...existing, status: 'scheduled', updatedAt: now }

      delete next.publishingStartedAt
      store.set(postId.toHexString(), next)

      return Promise.resolve(next)
    },
    markPublished: (teamId, postId, result, now) => {
      if (opts.failMarkPublished?.()) return Promise.reject(new Error('Mongo write failed'))
      const existing = store.get(postId.toHexString())

      if (existing?.teamId !== teamId || existing.status !== 'publishing')
        return Promise.resolve(null)
      const next: SocialPostRecord = {
        ...existing,
        status: 'published',
        publishedAt: now,
        externalPostId: result.externalPostId,
        ...(result.externalUrl ? { externalUrl: result.externalUrl } : {}),
        updatedAt: now,
      }

      store.set(postId.toHexString(), next)

      return Promise.resolve(next)
    },
    markFailed: (teamId, postId, errorMessage, now, uncertain = false) => {
      const existing = store.get(postId.toHexString())

      if (existing?.teamId !== teamId || existing.status !== 'publishing')
        return Promise.resolve(null)
      const next: SocialPostRecord = {
        ...existing,
        status: 'failed',
        lastError: errorMessage,
        ...(uncertain ? { publishOutcomeUncertain: true } : {}),
        updatedAt: now,
      }

      delete next.publishingStartedAt
      store.set(postId.toHexString(), next)

      return Promise.resolve(next)
    },
  }

  const app = new Hono<{ Variables: TeamAuthVariables & ConversationTeamAuthVariables }>()

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: err.code, message: err.message }, err.status as 400)
    }

    return c.json({ error: 'internal', message: err.message }, 500)
  })

  app.use('*', async (c, next) => {
    c.set('teamId', 'team-1')
    c.set('teamRole', opts.role ?? 'EDITOR')
    c.set('userId', 'user-founder')
    if (opts.asBot) {
      c.set('conversationAgent', {
        userId: 'user-founder',
        sessionId: 'bot-growth',
      } as unknown as ConversationTeamAuthVariables['conversationAgent'])
    }
    if (opts.asAgentRun) c.set('agentRun', true)
    if (opts.asCliToken) {
      c.set('cliToken', { tokenId: 'tok-1' } as unknown as TeamAuthVariables['cliToken'])
    }
    await next()
  })

  const routes = createSocialPostsRoutes({
    listPosts: (teamId, filter) =>
      Promise.resolve(
        [...store.values()]
          .filter(
            (p) =>
              p.teamId === teamId &&
              (!filter.status || p.status === filter.status) &&
              (!filter.channel || p.channel === filter.channel),
          )
          .slice(0, filter.limit),
      ),
    loadSyncPosts: (teamId) =>
      Promise.resolve([...store.values()].filter((p) => p.teamId === teamId)),
    findPost: (teamId, postId) => {
      const p = store.get(postId.toHexString())

      return Promise.resolve(p?.teamId === teamId ? p : null)
    },
    insertPost: (record) => {
      store.set(record._id.toHexString(), record)

      return Promise.resolve()
    },
    updatePostWithStatuses: (teamId, postId, allowed, set, unset, updateOpts) => {
      const existing = store.get(postId.toHexString())

      if (existing?.teamId !== teamId || !allowed.includes(existing.status))
        return Promise.resolve(null)
      if (updateOpts?.requireApproved && !existing.approvedByUserId) return Promise.resolve(null)
      const next = { ...existing, ...set } as Record<string, unknown>

      for (const key of Object.keys(unset ?? {})) Reflect.deleteProperty(next, key)
      store.set(postId.toHexString(), next as unknown as SocialPostRecord)

      return Promise.resolve(next as unknown as SocialPostRecord)
    },
    deletePost: (teamId, postId, delOpts) => {
      const existing = store.get(postId.toHexString())

      if (existing?.teamId !== teamId) return Promise.resolve(false)
      if (delOpts?.unapprovedDraftOnly) {
        if (!['draft', 'pending_approval'].includes(existing.status) || existing.approvedByUserId) {
          return Promise.resolve(false)
        }

        return Promise.resolve(store.delete(postId.toHexString()))
      }
      if (existing.status === 'publishing' || existing.status === 'published') {
        return Promise.resolve(false)
      }

      return Promise.resolve(store.delete(postId.toHexString()))
    },
    syncDashboard: (teamId, posts) => {
      syncCalls.push({ teamId, count: posts.length })

      return Promise.resolve({ updatedPanels: 2 })
    },
    publisher: opts.publisher,
    claimDeps,
  })

  app.route('/', routes)

  return { app, store, syncCalls, claimDeps }
}

describe('social-posts security, concurrency, and approval invariants', () => {
  test('Rejects all machine principals from human-only routes, while allowing Bot cleanup of unapproved drafts only', async () => {
    for (const mode of [{ asBot: true }, { asAgentRun: true }, { asCliToken: true }]) {
      const { app, store } = createHarness(mode)
      const created = await app.request('/posts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel: 'tiktok', title: 'Draft video' }),
      })
      const { post } = (await created.json()) as { post: { id: string } }

      expect(
        (
          await app.request(`/posts/${post.id}/approve`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
          })
        ).status,
      ).toBe(403)
      expect((await app.request(`/posts/${post.id}/publish`, { method: 'POST' })).status).toBe(403)

      // Deleting an unapproved draft/pending_approval post succeeds for Bots so they can scrap concepts
      expect((await app.request(`/posts/${post.id}`, { method: 'DELETE' })).status).toBe(200)

      // Deleting a human-approved/scheduled post remains strictly forbidden (403) for all machine principals
      const scheduledId = new ObjectId()
      const now = new Date('2026-12-03T01:00:00.000Z')

      store.set(scheduledId.toHexString(), {
        _id: scheduledId,
        teamId: 'team-1',
        channel: 'instagram',
        format: 'reel',
        title: 'Approved scheduled post',
        status: 'scheduled',
        approvedByUserId: 'user-founder',
        approvedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      expect(
        (await app.request(`/posts/${scheduledId.toHexString()}`, { method: 'DELETE' })).status,
      ).toBe(403)
    }
  })

  test('Editing reviewed content on an approved post invalidates approval and triggers sync', async () => {
    const { app, syncCalls } = createHarness({ asBot: false })
    const created = await app.request('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'tiktok', title: 'Original approved title' }),
    })
    const { post } = (await created.json()) as { post: { id: string } }

    await app.request(`/posts/${post.id}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })

    // Changing title without passing `status` MUST invalidate approval and revert to pending_approval
    const patchRes = await app.request(`/posts/${post.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Swapped title after approval' }),
    })

    expect(patchRes.status).toBe(200)
    const patched = (
      (await patchRes.json()) as {
        post: { status: string; approvedByUserId: string | null }
      }
    ).post

    expect(patched.status).toBe('pending_approval')
    expect(patched.approvedByUserId).toBeNull()
    expect(syncCalls).toHaveLength(3)

    // Delete also triggers sync
    expect((await app.request(`/posts/${post.id}`, { method: 'DELETE' })).status).toBe(200)
    expect(syncCalls).toHaveLength(4)
  })

  test('PATCH cannot downgrade a post that transitions to published between read and write', async () => {
    const postId = new ObjectId()
    const now = new Date()
    const record: SocialPostRecord = {
      _id: postId,
      teamId: 'team-1',
      channel: 'tiktok',
      format: 'tiktok',
      title: 'Scheduled post',
      status: 'scheduled',
      approvedByUserId: 'user-founder',
      createdAt: now,
      updatedAt: now,
    }
    const app = new Hono<{ Variables: TeamAuthVariables & ConversationTeamAuthVariables }>()

    app.onError((err, c) =>
      err instanceof AppError
        ? c.json({ error: err.code }, err.status as 400)
        : c.json({ error: 'internal' }, 500),
    )
    app.use('*', async (c, next) => {
      c.set('teamId', 'team-1')
      c.set('teamRole', 'EDITOR')
      c.set('userId', 'user-founder')
      await next()
    })
    app.route(
      '/',
      createSocialPostsRoutes({
        findPost: () => {
          const snapshot = { ...record }

          // Simulate concurrent publish finishing right after PATCH reads `scheduled`.
          record.status = 'published'
          record.externalPostId = 'ext-live-1'

          return Promise.resolve(snapshot)
        },
        updatePostWithStatuses: (_teamId, _id, allowed, set) => {
          if (!allowed.includes(record.status)) return Promise.resolve(null)
          Object.assign(record, set)

          return Promise.resolve(record)
        },
      }),
    )

    const patchRes = await app.request(`/posts/${postId.toHexString()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Stale edit' }),
    })

    expect(patchRes.status).toBe(409)
    expect(record.status).toBe('published')
    expect(record.externalPostId).toBe('ext-live-1')
  })

  test('Concurrent approve { publishNow: true } publishes strictly once (second gets 409)', async () => {
    let publishCount = 0
    const { app } = createHarness({
      publisher: {
        publish: async (p) => {
          await new Promise((r) => setTimeout(r, 20))
          publishCount += 1

          return { externalPostId: `ext-${p._id.toHexString()}-${String(publishCount)}` }
        },
      },
    })

    const created = await app.request('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'instagram', format: 'reel', title: 'Race test' }),
    })
    const { post } = (await created.json()) as { post: { id: string } }

    const [r1, r2] = await Promise.all([
      app.request(`/posts/${post.id}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ publishNow: true }),
      }),
      app.request(`/posts/${post.id}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ publishNow: true }),
      }),
    ])

    const statuses = [r1.status, r2.status].sort((a, b) => a - b)

    expect(statuses).toEqual([200, 409])
    expect(publishCount).toBe(1)
  })

  test('Provider success followed by DB finalization failure marks uncertain and blocks duplicate retry', async () => {
    let publishCount = 0
    const { app, store } = createHarness({
      failMarkPublished: () => true,
      publisher: {
        publish: () => {
          publishCount += 1

          return Promise.resolve({ externalPostId: 'ext-once' })
        },
      },
    })

    const created = await app.request('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'linkedin', title: 'Finalization failure test' }),
    })
    const { post } = (await created.json()) as { post: { id: string } }

    const res = await app.request(`/posts/${post.id}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publishNow: true }),
    })

    expect(res.status).toBe(500)
    expect(publishCount).toBe(1)
    expect(store.get(post.id)?.publishOutcomeUncertain).toBe(true)

    // Retry MUST be blocked (409) so we NEVER double-publish externally
    const retry = await app.request(`/posts/${post.id}/publish`, { method: 'POST' })

    expect(retry.status).toBe(409)
    expect(publishCount).toBe(1)
  })

  test('Unconfigured 503 publisher rolls post back to scheduled (not failed)', async () => {
    const { app, store } = createHarness()
    const created = await app.request('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'twitter', title: 'Unconfigured channel test' }),
    })
    const { post } = (await created.json()) as { post: { id: string } }

    const res = await app.request(`/posts/${post.id}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publishNow: true }),
    })

    expect(res.status).toBe(503)
    expect(store.get(post.id)?.status).toBe('scheduled')
  })

  test('processDueSocialPosts recovers stale publishing posts, skips unapproved, and syncs teams', async () => {
    const now = new Date('2026-12-02T20:00:00.000Z')
    const staleStranded: SocialPostRecord = {
      _id: new ObjectId(),
      teamId: 'team-1',
      channel: 'tiktok',
      format: 'tiktok',
      title: 'Stranded mid-publish',
      status: 'publishing',
      publishingStartedAt: new Date('2026-12-02T19:40:00.000Z'),
      approvedByUserId: 'user-founder',
      createdAt: now,
      updatedAt: now,
    }
    const dueApproved: SocialPostRecord = {
      _id: new ObjectId(),
      teamId: 'team-1',
      channel: 'tiktok',
      format: 'tiktok',
      title: 'Approved due video',
      status: 'scheduled',
      scheduledAt: new Date('2026-12-02T19:00:00.000Z'),
      approvedByUserId: 'user-founder',
      createdAt: now,
      updatedAt: now,
    }
    const unapproved: SocialPostRecord = {
      _id: new ObjectId(),
      teamId: 'team-1',
      channel: 'tiktok',
      format: 'tiktok',
      title: 'Unapproved row',
      status: 'scheduled',
      scheduledAt: new Date('2026-12-02T18:00:00.000Z'),
      createdAt: now,
      updatedAt: now,
    }
    const rows = [staleStranded, dueApproved, unapproved]
    const syncedTeams: string[] = []

    const res = await processDueSocialPosts({
      now: () => now,
      recoverStale: (cutoff) => {
        let count = 0

        for (const row of rows) {
          if (
            row.status === 'publishing' &&
            (!row.publishingStartedAt || row.publishingStartedAt <= cutoff)
          ) {
            row.status = 'failed'
            row.publishOutcomeUncertain = true
            count += 1
          }
        }

        return Promise.resolve(count)
      },
      claimNextDue: (ts) => {
        const match = rows.find(
          (r) =>
            r.status === 'scheduled' &&
            r.scheduledAt &&
            r.scheduledAt <= ts &&
            Boolean(r.approvedByUserId) &&
            !r.publishOutcomeUncertain,
        )

        if (!match) return Promise.resolve(null)
        match.status = 'publishing'

        return Promise.resolve(match)
      },
      rollbackScheduled: () => Promise.resolve(null),
      markPublished: (_teamId, id, result) => {
        const row = rows.find((r) => r._id.equals(id))

        if (!row) return Promise.resolve(null)
        row.status = 'published'
        row.externalPostId = result.externalPostId

        return Promise.resolve(row)
      },
      markFailed: () => Promise.resolve(null),
      onTeamChanged: (teamId) => {
        syncedTeams.push(teamId)

        return Promise.resolve()
      },
      publisher: { publish: () => Promise.resolve({ externalPostId: 'pub-1' }) },
    })

    expect(res).toEqual({ recovered: 1, claimed: 1, published: 1, failed: 0 })
    expect(staleStranded.status).toBe('failed')
    expect(staleStranded.publishOutcomeUncertain).toBe(true)
    expect(dueApproved.status).toBe('published')
    expect(unapproved.status).toBe('scheduled')
    expect(syncedTeams).toEqual(['team-1'])
  })

  test('Rejects unsafe mediaUrl schemes, enforces dashboard visibility policy, and ranks outliers', async () => {
    const { app } = createHarness({ asBot: true })
    const badScheme = ['java', 'script:alert(1)'].join('')
    const badMedia = await app.request('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'tiktok', title: 'XSS', mediaUrl: badScheme }),
    })

    expect(badMedia.status).toBe(400)

    // Personal dashboards owned by another user cannot be edited by a different editor
    expect(
      canEditDashboard(
        { visibility: 'personal', createdBy: 'user-other' },
        { userId: 'user-founder', role: 'EDITOR' },
      ),
    ).toBe(false)

    const now = new Date('2026-12-02T18:00:00.000Z')
    const projected = projectSocialPostsToPanels([
      {
        _id: new ObjectId(),
        teamId: 'team-1',
        channel: 'tiktok',
        format: 'tiktok',
        title: 'Runner up',
        status: 'published',
        outlierMultiplier: 2.1,
        metrics: { views: 20_000, saves: 1_000 },
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new ObjectId(),
        teamId: 'team-1',
        channel: 'instagram',
        format: 'reel',
        title: 'Breakout winner',
        status: 'published',
        outlierMultiplier: 4.5,
        metrics: { views: 80_000, saves: 6_000 },
        createdAt: now,
        updatedAt: now,
      },
    ])

    if (projected.media.kind === 'feed') {
      expect(projected.media.items.map((i) => i.title)).toEqual(['Breakout winner', 'Runner up'])
    }
    expect(projected.summary.avgSaveRatePct).toBe(7)
    expect(projected.summary.topOutlierMultiplier).toBe(4.5)
  })

  test('Bot can mark an already human-approved scheduled or failed post as published with externalUrl', async () => {
    const { app, store, syncCalls } = createHarness({ asBot: true })
    const now = new Date('2026-12-03T01:00:00.000Z')
    const scheduledId = new ObjectId()
    const failedId = new ObjectId()

    store.set(scheduledId.toHexString(), {
      _id: scheduledId,
      teamId: 'team-1',
      channel: 'instagram',
      format: 'reel',
      title: 'Instagram Web Reel',
      status: 'scheduled',
      scheduledAt: now,
      approvedByUserId: 'user-founder',
      approvedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    store.set(failedId.toHexString(), {
      _id: failedId,
      teamId: 'team-1',
      channel: 'twitter',
      format: 'thread',
      title: 'Recovered X thread',
      status: 'failed',
      approvedByUserId: 'user-founder',
      approvedAt: now,
      lastError: 'Temporary webhook timeout',
      publishOutcomeUncertain: true,
      createdAt: now,
      updatedAt: now,
    })

    const pubRes = await app.request(`/posts/${scheduledId.toHexString()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        status: 'published',
        externalUrl: 'https://www.instagram.com/reel/abc123/',
        externalPostId: 'ig-abc123',
      }),
    })

    expect(pubRes.status).toBe(200)
    const pubJson = (await pubRes.json()) as {
      post: {
        status: string
        publishedAt: string | null
        externalUrl: string | null
        approvedByUserId: string | null
      }
    }

    expect(pubJson.post.status).toBe('published')
    expect(pubJson.post.publishedAt).toBeTruthy()
    expect(pubJson.post.externalUrl).toBe('https://www.instagram.com/reel/abc123/')
    expect(pubJson.post.approvedByUserId).toBe('user-founder')
    expect(syncCalls).toHaveLength(1)

    const recRes = await app.request(`/posts/${failedId.toHexString()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        status: 'published',
        externalUrl: 'https://x.com/cerin/status/999',
      }),
    })

    expect(recRes.status).toBe(200)
    const recJson = (await recRes.json()) as {
      post: { status: string; lastError: string | null; publishOutcomeUncertain: boolean }
    }

    expect(recJson.post.status).toBe('published')
    expect(recJson.post.lastError).toBeNull()
    expect(recJson.post.publishOutcomeUncertain).toBe(false)
  })

  test('Rejects marking an unapproved post as published or tampering with content while marking published', async () => {
    const { app, store } = createHarness({ asBot: true })
    const now = new Date('2026-12-03T01:00:00.000Z')
    const pendingId = new ObjectId()
    const approvedId = new ObjectId()

    store.set(pendingId.toHexString(), {
      _id: pendingId,
      teamId: 'team-1',
      channel: 'instagram',
      format: 'post',
      title: 'Not approved yet',
      status: 'pending_approval',
      createdAt: now,
      updatedAt: now,
    })
    store.set(approvedId.toHexString(), {
      _id: approvedId,
      teamId: 'team-1',
      channel: 'instagram',
      format: 'post',
      title: 'Approved copy',
      status: 'scheduled',
      approvedByUserId: 'user-founder',
      approvedAt: now,
      createdAt: now,
      updatedAt: now,
    })

    const unapprovedRes = await app.request(`/posts/${pendingId.toHexString()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'published', externalUrl: 'https://instagram.com/p/1' }),
    })

    expect(unapprovedRes.status).toBe(409)
    expect(((await unapprovedRes.json()) as { error?: string }).error).toBe('post_not_approved')

    const tamperRes = await app.request(`/posts/${approvedId.toHexString()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        status: 'published',
        title: 'Sneaky unapproved rewrite',
        externalUrl: 'https://instagram.com/p/2',
      }),
    })

    expect(tamperRes.status).toBe(409)
    expect(((await tamperRes.json()) as { error?: string }).error).toBe(
      'cannot_edit_while_publishing',
    )
    expect(store.get(approvedId.toHexString())?.status).toBe('scheduled')
  })

  test('Supports open platforms, formats, multi-slide mediaUrls, and local Computer assetPaths', async () => {
    const { app } = createHarness({ asBot: true })
    const created = await app.request('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        channel: 'Threads',
        format: 'newsletter',
        title: 'Behind the build',
        mediaUrls: ['https://cdn.northwind.studio/s1.png', 'https://cdn.northwind.studio/s2.png'],
        assetPaths: ['/workspace/renders/slide-1.png', '/workspace/renders/slide-2.png'],
      }),
    })

    expect(created.status).toBe(201)
    const { post } = (await created.json()) as {
      post: { channel: string; format: string; mediaUrls: string[]; assetPaths: string[] }
    }

    expect(post.channel).toBe('threads')
    expect(post.format).toBe('newsletter')
    expect(post.mediaUrls).toHaveLength(2)
    expect(post.assetPaths).toEqual([
      '/workspace/renders/slide-1.png',
      '/workspace/renders/slide-2.png',
    ])

    const now = new Date('2026-12-03T01:00:00.000Z')
    const projected = projectSocialPostsToPanels([
      {
        _id: new ObjectId(),
        teamId: 'team-1',
        channel: 'bluesky',
        format: 'story',
        title: 'Carousel preview',
        status: 'scheduled',
        mediaUrls: ['https://cdn.northwind.studio/c1.png', 'https://cdn.northwind.studio/c2.png'],
        createdAt: now,
        updatedAt: now,
      },
    ])

    if (projected.calendar.kind === 'feed') {
      expect(projected.calendar.items[0]?.mediaUrl).toBe('https://cdn.northwind.studio/c1.png')
      expect(projected.calendar.items[0]?.slideCount).toBe(2)
    }
  })
})
