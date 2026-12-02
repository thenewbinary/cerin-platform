import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { CalendarView } from './CalendarView'

import type { DashboardFeedItem } from '../schema'

// Run with: cd apps/desktop && bun test src/dashboards/outputs/CalendarView.test.tsx

// Local times, so the tests hold in any time zone. Wednesday 2 December 2026.
const today = new Date(2026, 11, 2, 9, 0)
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour).toISOString()

const items: DashboardFeedItem[] = [
  {
    id: 'reel',
    title: 'Behind the scenes reel',
    channel: 'instagram',
    format: 'reel',
    durationSec: 34,
    status: 'pending_approval',
    scheduledAt: at(3, 15),
  },
  {
    id: 'carousel',
    title: 'Seven launch lessons',
    channel: 'linkedin',
    format: 'carousel',
    slideCount: 7,
    status: 'scheduled',
    scheduledAt: at(3, 9),
  },
  {
    id: 'thread',
    title: 'What we learned shipping on a Friday',
    channel: 'x',
    format: 'thread',
    author: '@cerin',
    status: 'published',
    publishedAt: at(1),
  },
  ...[4, 5, 6, 7].map((n) => ({
    id: `busy-${String(n)}`,
    title: `Busy day post ${String(n)}`,
    status: 'draft',
    scheduledAt: at(18, n + 8),
  })),
  { id: 'idea', title: 'Holiday giveaway idea', status: 'draft' },
]

test('the week opens on this week with visual cards, sign-off and quick-add', () => {
  const markup = renderToStaticMarkup(
    createElement(CalendarView, { items, today, onAction: () => undefined }),
  )

  assert.equal((markup.match(/<li[ >]/g) ?? []).length, 7, 'seven day columns')
  assert.match(markup, /aria-current="date"[^>]*>2</)
  // Earlier post first on a shared day.
  assert.ok(markup.indexOf('Seven launch lessons') < markup.indexOf('Behind the scenes reel'))
  assert.match(markup, /aspect-\[9\/16\]/)
  assert.match(markup, /aspect-\[4\/5\]/)
  assert.match(markup, /0:34/)
  assert.match(markup, /7 slides/)
  assert.match(markup, /Needs sign-off/)
  assert.match(markup, /Scheduled/)
  assert.match(markup, /Published/)
  assert.match(markup, />Approve</)
  assert.match(markup, /aria-label="Add a post on Thursday, December 3"/)
  // A text post is previewed as text, with its platform and account above.
  assert.match(markup, /X · @cerin/)
  // Undated posts stay in view; posts in other weeks do not crowd this one.
  assert.match(markup, /Unscheduled/)
  assert.match(markup, /Holiday giveaway idea/)
  assert.doesNotMatch(markup, /Busy day post/)
})

test('without a way to reach the Bot, the calendar shows no actions', () => {
  const markup = renderToStaticMarkup(createElement(CalendarView, { items, today }))

  assert.doesNotMatch(markup, />Approve</)
  assert.doesNotMatch(markup, /Add a post on/)
})

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')

async function mount(onAction: (prompt: string, options?: { send?: boolean }) => void) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(CalendarView, { items, today, onAction }))
  })
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined
  const click = (name: string) =>
    act(async () => {
      button(name)?.click()
    })

  return { container, button, click, unmount: () => act(() => root.unmount()) }
}

test('Approve sends once and holds its sent state; Edit opens the composer unsent', async () => {
  const calls: { prompt: string; options?: { send?: boolean } }[] = []
  const { button, click, unmount } = await mount((prompt, options) =>
    calls.push({ prompt, options }),
  )

  await click('Approve')
  assert.equal(calls.length, 1)
  assert.match(calls[0].prompt, /^I approve the Instagram reel "Behind the scenes reel"/)
  assert.equal(calls[0].options, undefined)
  assert.ok(button('Sent to Bot')?.disabled)
  await click('Sent to Bot')
  assert.equal(calls.length, 1, 'a second press does not ask again')

  await click('Edit')
  assert.match(calls[1].prompt, /What to change: $/)
  assert.deepEqual(calls[1].options, { send: false })

  await click('Add a post on Friday, December 4')
  assert.match(calls[2].prompt, /Friday, December 4, 2026/)
  assert.deepEqual(calls[2].options, { send: false })
  await unmount()
})

test('Month shows three posts a day and the overflow opens that week', async () => {
  const { container, click, unmount } = await mount(() => undefined)

  await click('Next week')
  await click('Next week')
  assert.match(container.textContent ?? '', /Busy day post 4/)
  await click('Month')
  assert.match(container.textContent ?? '', /December 2026/)
  assert.match(container.textContent ?? '', /Busy day post 6/)
  assert.doesNotMatch(container.textContent ?? '', /Busy day post 7/)
  await click('+1 more')
  assert.match(container.textContent ?? '', /Busy day post 7/)
  assert.ok(container.querySelector('[aria-current="date"]') === null, 'today is not in that week')

  await click('List')
  assert.equal(container.querySelectorAll('ol > li').length, items.length)
  await unmount()
})
