import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DashboardFeedItem, DashboardPanel, DashboardPanelOutput } from '../schema'

// Run with: cd apps/desktop && bun test src/dashboards/studio/SocialStudioView.test.tsx

// Loaded before the DOM globals exist, so analytics stays off as it does in the other tests.
const { SocialStudioView } = await import('./SocialStudioView')
const { isSocialStudioDashboard, studioData, studioTabs } = await import('./studioModel')

const dom = new Window()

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

function panel(id: string, output: DashboardPanelOutput, sourceMode = 'agent'): DashboardPanel {
  const snapshot = {
    id: `${id}-snap`,
    panelId: id,
    dashboardId: 'dash-1',
    scriptVersion: 1,
    codeHash: '',
    params: {},
    paramsHash: '',
    requestedAt: '2026-12-01T09:00:00.000Z',
    executedAt: '2026-12-01T09:00:00.000Z',
    finishedAt: '2026-12-01T09:05:00.000Z',
    status: 'complete' as const,
    output,
    error: null,
    runtimeId: null,
    sandboxId: null,
    durationMs: 1,
    createdAt: '2026-12-01T09:05:00.000Z',
  }

  return {
    id,
    dashboardId: 'dash-1',
    title: output.title,
    kind: output.kind,
    sourceMode: sourceMode as DashboardPanel['sourceMode'],
    scriptVersion: 1,
    code: '',
    versions: [],
    staticParams: null,
    credentialAccess: null,
    currentSnapshot: snapshot,
    lastSuccessfulSnapshot: snapshot,
    createdBy: 'u1',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

const feed = (title: string, view: 'calendar' | 'media', items: DashboardFeedItem[]) =>
  ({ kind: 'feed', title, view, items }) as DashboardPanelOutput

const panels = [
  panel(
    'cal',
    feed('Content calendar', 'calendar', [
      {
        id: 'live',
        title: 'Founder teardown Reel',
        channel: 'instagram',
        status: 'scheduled',
        scheduledAt: '2026-12-03T15:00:00.000Z',
      },
      {
        id: 'draft',
        title: 'Brand Kit walkthrough',
        channel: 'tiktok',
        status: 'pending_approval',
        scheduledAt: '2026-12-04T15:00:00.000Z',
      },
    ]),
  ),
  panel(
    'top',
    feed('Top videos', 'media', [
      {
        id: 'hit',
        title: 'We banned 14 clichés',
        channel: 'tiktok',
        outlierMultiplier: 4.2,
        metrics: { views: 218000 },
        url: 'https://www.tiktok.com/@n/video/1',
      },
    ]),
  ),
  panel('chan', {
    kind: 'status_list',
    title: 'Channels',
    items: [{ id: 'li', label: 'LinkedIn', sublabel: 'Token expires in 2 days', status: 'warn' }],
  } as DashboardPanelOutput),
]

async function render(extra: Partial<Parameters<typeof SocialStudioView>[0]> = {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const prompts: string[] = []
  const rerender = (next: DashboardPanel[]) =>
    act(async () => {
      root.render(
        createElement(SocialStudioView, {
          panels: next,
          dashboardId: 'dash-1',
          onOpenAgentChat: (prompt: string) => prompts.push(prompt),
          onAskBotUpdate: () => undefined,
          today: new Date('2026-12-02T12:00:00.000Z'),
          ...extra,
        }),
      )
    })

  await rerender(panels)
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as
      HTMLButtonElement | undefined
  const tab = (name: RegExp) =>
    [...container.querySelectorAll('[role="tab"]')].find((b) => name.test(b.textContent ?? '')) as
      HTMLElement | undefined

  return { container, prompts, button, tab, rerender, unmount: () => act(() => root.unmount()) }
}

test('only a page with a Bot-reported calendar or top posts opens as the studio', () => {
  assert.equal(isSocialStudioDashboard(panels), true)
  assert.equal(isSocialStudioDashboard(panels.map((p) => ({ ...p, sourceMode: 'script' }))), false)
  assert.equal(isSocialStudioDashboard([panels[2]]), false)
})

const chart = panel('chart', { kind: 'chart', title: 'Followers' } as DashboardPanelOutput)
const brief = (id: string) =>
  panel(id, { kind: 'brief', title: `Brief ${id}` } as DashboardPanelOutput)
const script = panel(
  'script',
  { kind: 'scalar', title: 'Revenue' } as DashboardPanelOutput,
  'script',
)
const withExtras = [...panels, brief('b1'), chart, brief('b2'), script, panels[2]]

test('panels the studio has no surface for keep it a studio and land in Analytics', () => {
  assert.equal(isSocialStudioDashboard([panels[0], chart]), true)
  assert.equal(isSocialStudioDashboard(withExtras), true)
  const data = studioData(withExtras)

  assert.equal(data.brief?.panel.id, 'b1')
  assert.equal(data.channels?.panel.id, 'chan')
  assert.deepEqual(
    data.extras.map((p) => p.id),
    ['chart', 'b2', 'script', 'chan'],
  )
  assert.deepEqual(studioTabs(data).at(-1), { tab: 'analytics', count: 4 })
  assert.equal(
    studioTabs(studioData(panels)).some((t) => t.tab === 'analytics'),
    false,
  )
})

test('the Analytics tab draws the extra panels through renderExtraPanels', async () => {
  const seen: string[][] = []
  const { container, tab, rerender, unmount } = await render({
    renderExtraPanels: (extras) => {
      seen.push(extras.map((p) => p.id))

      return createElement('p', null, 'extra panels drawn')
    },
  })

  await rerender([...panels, chart, brief('b1'), brief('b2')])
  assert.match(tab(/Analytics/)?.textContent ?? '', /2/)
  await act(async () => tab(/Analytics/)?.click())
  assert.match(container.textContent ?? '', /extra panels drawn/)
  assert.deepEqual(seen.at(-1), ['chart', 'b2'])
  await unmount()
})

test('without renderExtraPanels the Analytics tab still names every extra panel', async () => {
  const { container, tab, rerender, unmount } = await render()

  await rerender([...panels, chart])
  await act(async () => tab(/Analytics/)?.click())
  assert.match(container.textContent ?? '', /Followers/)
  await unmount()
})

function instagramOnly() {
  const output = panels[0].currentSnapshot?.output as Extract<
    DashboardPanelOutput,
    { kind: 'feed' }
  >

  return panel(
    'cal',
    feed(
      'Content calendar',
      'calendar',
      output.items.filter((i) => i.id === 'live'),
    ),
  )
}

test('a channel filter or post the Bot stops reporting falls back instead of leaving the calendar empty', async () => {
  const { container, button, rerender, unmount } = await render()
  const aside = () => container.querySelector('aside')?.textContent ?? ''
  const inCalendar = (title: RegExp) =>
    [...container.querySelectorAll('button')].some(
      (b) => b.closest('aside') === null && title.test(b.textContent ?? ''),
    )

  await act(async () => button('TikTok')?.click())
  assert.equal(inCalendar(/Founder teardown Reel/), false)
  assert.match(aside(), /Brand Kit walkthrough/)

  await rerender([instagramOnly(), ...panels.slice(1)])
  assert.equal(button('TikTok'), undefined)
  assert.equal(inCalendar(/Founder teardown Reel/), true)
  assert.match(aside(), /Founder teardown Reel/)
  await unmount()
})

test('a tab with nothing left to show falls back to the first tab', async () => {
  const { tab, rerender, unmount } = await render()

  await act(async () => tab(/Top Videos/)?.click())
  await rerender([panels[0], panels[2]])
  assert.equal(tab(/Top Videos/), undefined)
  assert.equal(tab(/Calendar/)?.getAttribute('aria-selected'), 'true')
  await unmount()
})

test('the inspector opens on the post waiting for sign-off, and approving asks its panel once', async () => {
  const { container, prompts, button, unmount } = await render()
  const inspector = container.querySelector('aside')

  assert.match(inspector?.textContent ?? '', /Brand Kit walkthrough/)
  assert.match(container.textContent ?? '', /1 to approve/)
  assert.match(container.textContent ?? '', /Token expires in 2 days/)
  await act(async () => button('Approve & schedule')?.click())
  await act(async () => button('Approve & schedule')?.click())
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /Brand Kit walkthrough/)
  assert.match(prompts[0], /panel ID "cal"/)
  await unmount()
})

test('choosing a calendar post shows it in the inspector', async () => {
  const { container, unmount } = await render()
  const post = [...container.querySelectorAll('button')].find((b) =>
    /Founder teardown Reel/.test(b.textContent ?? ''),
  ) as HTMLButtonElement | undefined

  await act(async () => post?.click())
  assert.match(container.querySelector('aside')?.textContent ?? '', /Founder teardown Reel/)
  await unmount()
})

test('Top Videos leads with the biggest outlier and remixes it through its own panel', async () => {
  const { container, prompts, button, tab, unmount } = await render()

  await act(async () => tab(/Top Videos/)?.click())
  assert.match(container.textContent ?? '', /4\.2×/)
  assert.match(container.textContent ?? '', /We banned 14 clichés/)
  await act(async () => button('Remix this hook')?.click())
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /panel ID "top"/)
  await unmount()
})
