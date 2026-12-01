import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { isBrowserProfileId } from '@/lib/claude-code-preview/browser-profile-id'
import { errorHandler } from '@/lib/errors'
import { useRuntimeDesktop } from '@/lib/test/doubles/claude-code-preview-runtime-desktop'
import { useSessionBrowserTabs } from '@/lib/test/doubles/claude-code-preview-session-browser-tabs'
import { useSessionDockProxy } from '@/lib/test/doubles/claude-code-preview-session-dock-proxy'

import type { TeamAuthVariables } from '@/middleware/auth'

const workProfileId = '11111111-1111-4111-8111-111111111111'
const openCalls: { target: Record<string, unknown> }[] = []
const fetchCalls: { request: Record<string, unknown> }[] = []

useRuntimeDesktop({
  runtimeDesktopEvents: () => ({}),
})
useSessionBrowserTabs({
  browserTabsOf: () => [],
  closeSessionDockTab: async () => {},
  focusSessionBrowserTab: async () => {},
  openSessionDockTab: async (
    _team: string,
    _user: string,
    _session: string,
    target: Record<string, unknown>,
  ) => {
    openCalls.push({ target })

    return 'new-tab'
  },
  sessionBrowserViewTarget: async () => ({}),
  sessionDock: async () => ({ tabs: [], activeTabId: null, recent: [] }),
})
useSessionDockProxy({
  fetchThroughDock: async (
    _team: string,
    _user: string,
    _session: string,
    request: Record<string, unknown>,
  ) => {
    fetchCalls.push({ request })

    return { status: 200, url: String(request.url), headers: {}, body: '' }
  },
  invalidDockFetch: (request: { profileId?: unknown }) =>
    request.profileId !== undefined && !isBrowserProfileId(request.profileId)
      ? 'profileId is not a browser profile id.'
      : undefined,
})
const { registerBrowserTabRoutes } = await import('./browser-tabs')
const app = new Hono<{ Variables: TeamAuthVariables }>()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId', 't1')
  c.set('userId', 'u1')
  await next()
})
registerBrowserTabRoutes(app)

const open = (body: Record<string, unknown>) =>
  app.request('/browser-tabs/s1', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

const fetchPage = (body: Record<string, unknown>) =>
  app.request('/browser-tabs/s1/fetch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

test('Dock open preserves omission and canonical presence but rejects every supplied invalid value', async () => {
  openCalls.length = 0
  expect((await open({ href: '/teams/t1/files' })).status).toBe(200)
  expect(openCalls.at(-1)?.target).toEqual({ href: '/teams/t1/files' })

  expect((await open({ href: '/teams/t1/browser', profileId: workProfileId })).status).toBe(200)
  expect(openCalls.at(-1)?.target).toEqual({
    href: '/teams/t1/browser',
    profileId: workProfileId,
  })

  for (const profileId of ['', 'work', 'persist:browser', null, false, true, 0, 1, [], {}]) {
    const response = await open({ href: '/teams/t1/files', profileId })

    expect(response.status).toBe(400)
  }
  expect(openCalls).toHaveLength(2)
})

test('Dock fetch preserves omission and canonical presence but rejects every supplied invalid value', async () => {
  fetchCalls.length = 0
  expect((await fetchPage({ url: 'http://localhost:3000/' })).status).toBe(200)
  expect('profileId' in (fetchCalls.at(-1)?.request ?? {})).toBe(false)

  expect(
    (
      await fetchPage({
        url: 'http://localhost:3000/work',
        profileId: workProfileId,
      })
    ).status,
  ).toBe(200)
  expect(fetchCalls.at(-1)?.request.profileId).toBe(workProfileId)

  for (const profileId of ['', 'work', 'persist:browser', null, false, true, 0, 1, [], {}]) {
    const response = await fetchPage({ url: 'http://localhost:3000/', profileId })

    expect(response.status).toBe(400)
  }
  expect(fetchCalls).toHaveLength(2)
})
