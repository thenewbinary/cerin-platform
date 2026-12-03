import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DashboardPanel, DashboardPanelOutput } from '../schema'

// Run with: cd apps/desktop && bun test src/dashboards/studio/StudioPostActions.test.tsx

const toasts: { kind: string; title: unknown; description?: unknown }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: unknown) => toasts.push({ kind: 'success', title }),
    error: (title: unknown, description?: unknown) =>
      toasts.push({ kind: 'error', title, description }),
    apiError: (title: unknown) => toasts.push({ kind: 'apiError', title }),
  },
}))

// Loaded before the DOM globals exist, so analytics stays off as it does in the other tests.
const { SocialStudioView } = await import('./SocialStudioView')

const STORED = '65f1c0ffee0000000000abcd'
const SCHEDULED = '65f1c0ffee0000000000dcba'
const atlasError = (code: string, message: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)

const dom = new Window()
const calls: { method: string; args: unknown[] }[] = []
let approveError: Error | null = null
let publishAnswer: () => Promise<unknown> = async () => {
  throw atlasError('social_publisher_not_configured', 'No social publisher is connected.')
}

Object.assign(dom, {
  api: {
    atlasApproveSocialPost: async (...args: unknown[]) => {
      calls.push({ method: 'approve', args })
      if (approveError) throw approveError

      return { post: { id: args[1], status: 'scheduled' } }
    },
    atlasPublishSocialPost: async (...args: unknown[]) => {
      calls.push({ method: 'publish', args })

      return publishAnswer()
    },
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')

type Item = { id: string; status: string; scheduledAt?: string }

function calendar(items: Item[]): DashboardPanel {
  const output = {
    kind: 'feed',
    title: 'Content calendar',
    view: 'calendar',
    items: items.map((item, i) => ({
      title: `Post ${item.id}`,
      channel: 'tiktok',
      scheduledAt: `2026-12-0${3 + i}T15:00:00.000Z`,
      ...item,
    })),
  } as DashboardPanelOutput
  const snapshot = { id: 'snap', status: 'complete', output, finishedAt: '2026-12-01T09:05:00Z' }

  return {
    id: 'cal',
    dashboardId: 'dash-1',
    title: output.title,
    kind: output.kind,
    sourceMode: 'agent',
    currentSnapshot: snapshot,
    lastSuccessfulSnapshot: snapshot,
  } as unknown as DashboardPanel
}

async function render(items: Item[]) {
  calls.length = 0
  toasts.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const prompts: string[] = []
  let refreshes = 0

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(SocialStudioView, {
          panels: [calendar(items)],
          dashboardId: 'dash-1',
          teamId: 'team-1',
          onRefreshDashboard: async () => {
            refreshes += 1
          },
          onOpenAgentChat: (prompt: string) => prompts.push(prompt),
          onAskBotUpdate: () => undefined,
          today: new Date('2026-12-02T12:00:00.000Z'),
        }),
      ),
    )
  })
  const button = (text: string) =>
    [...container.querySelectorAll('aside button')].find((b) => b.textContent?.trim() === text) as
      HTMLButtonElement | undefined
  const click = (text: string) =>
    act(async () => {
      button(text)?.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  return {
    container,
    prompts,
    button,
    click,
    refreshes: () => refreshes,
    unmount: () => act(() => root.unmount()),
  }
}

test('approving a stored post calls the backend once and refreshes, without a chat prompt', async () => {
  approveError = null
  const view = await render([{ id: STORED, status: 'pending_approval' }])

  await view.click('Approve & schedule')
  await view.click('Approve & schedule')
  assert.deepEqual(
    calls.map((c) => c.method),
    ['approve'],
  )
  assert.deepEqual(calls[0].args, ['team-1', STORED, { scheduledAt: '2026-12-03T15:00:00.000Z' }])
  assert.equal(view.refreshes(), 1)
  assert.equal(view.prompts.length, 0)
  assert.deepEqual(toasts, [{ kind: 'success', title: 'Approved and scheduled' }])
  await view.unmount()
})

test('a Bot-only calendar item is approved through the Bot chat', async () => {
  const view = await render([{ id: 'draft', status: 'pending_approval' }])

  await view.click('Approve & schedule')
  assert.equal(calls.length, 0)
  assert.equal(view.prompts.length, 1)
  assert.match(view.prompts[0], /Post draft/)
  await view.unmount()
})

test('a stored id the backend does not hold falls back to the Bot chat', async () => {
  approveError = atlasError('not_found', 'Social post not found.')
  const view = await render([{ id: STORED, status: 'pending_approval' }])

  await view.click('Approve & schedule')
  assert.equal(calls.length, 1)
  assert.equal(view.prompts.length, 1)
  assert.match(view.prompts[0], new RegExp(`Post ${STORED}`))
  assert.equal(toasts.length, 0)
  approveError = null
  await view.unmount()
})

test('Publish now on a scheduled post explains a missing publisher and stays usable', async () => {
  const view = await render([{ id: SCHEDULED, status: 'scheduled' }])

  await view.click('Publish now')
  assert.deepEqual(calls[0], { method: 'publish', args: ['team-1', SCHEDULED] })
  assert.deepEqual(toasts, [
    {
      kind: 'error',
      title: 'Connect a social channel first',
      description: 'Ask your Growth Bot to connect this channel before publishing.',
    },
  ])
  const publish = [...view.container.querySelectorAll('aside button')].find(
    (b) => b.textContent?.trim() === 'Publish now',
  ) as HTMLButtonElement | undefined

  assert.equal(publish?.disabled, false)
  assert.equal(view.refreshes(), 0)
  await view.unmount()
})

test('a stored post without a valid date is approved by the Bot, never published at once', async () => {
  for (const scheduledAt of [undefined, 'not a date']) {
    const view = await render([{ id: STORED, status: 'pending_approval', scheduledAt }])

    await view.click('Approve & schedule')
    assert.equal(calls.length, 0)
    assert.equal(view.prompts.length, 1)
    assert.match(view.prompts[0], new RegExp(`Post ${STORED}`))
    await view.unmount()
  }
})

test('a backend without the approve route falls back to the Bot chat', async () => {
  approveError = atlasError('route_not_found', 'Route POST /teams/team-1/social/posts not found')
  const view = await render([{ id: STORED, status: 'pending_approval' }])

  await view.click('Approve & schedule')
  assert.equal(calls.length, 1)
  assert.equal(view.prompts.length, 1)
  assert.equal(toasts.length, 0)
  assert.equal(view.button('Approve & schedule')?.disabled, true)
  approveError = null
  await view.unmount()
})

test('a publish the channel refused explains why and can be retried', async () => {
  publishAnswer = async () => ({
    published: false,
    post: { id: SCHEDULED, status: 'failed', lastError: 'TikTok rejected the video.' },
  })
  const view = await render([{ id: SCHEDULED, status: 'scheduled' }])

  await view.click('Publish now')
  assert.deepEqual(toasts, [
    { kind: 'error', title: 'Couldn’t publish post', description: 'TikTok rejected the video.' },
  ])
  assert.equal(view.refreshes(), 1)
  assert.equal(view.button('Publish now')?.disabled, false)
  await view.unmount()
})

test('a failed stored post offers Retry publish', async () => {
  publishAnswer = async () => ({ published: true, post: { id: SCHEDULED, status: 'published' } })
  const view = await render([{ id: SCHEDULED, status: 'failed' }])

  assert.equal(view.button('Publish now'), undefined)
  await view.click('Retry publish')
  assert.deepEqual(calls[0], { method: 'publish', args: ['team-1', SCHEDULED] })
  assert.deepEqual(toasts, [{ kind: 'success', title: 'Published' }])
  await view.unmount()
})
