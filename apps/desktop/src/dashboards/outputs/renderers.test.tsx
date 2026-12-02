import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { BriefView } from './BriefView'
import { CalendarView } from './CalendarView'
import { FeedView } from './FeedView'
import { StatusListView } from './StatusListView'

import type { DashboardFeedItem, DashboardPanelOutput } from '../schema'

// Built at runtime so the linter's no-script-url rule does not flag the fixture.
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

type Output<K extends DashboardPanelOutput['kind']> = Extract<DashboardPanelOutput, { kind: K }>

const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node)

const items: DashboardFeedItem[] = [
  {
    id: 'later',
    title: 'Holiday launch thread',
    channel: 'twitter',
    status: 'scheduled',
    scheduledAt: '2026-12-05T15:00:00Z',
    metrics: { likes: 1200 },
    url: 'https://x.com/cerin/status/2',
  },
  {
    id: 'sooner',
    title: 'Behind the scenes reel',
    summary: 'Studio tour, 30 seconds.',
    channel: 'instagram',
    status: 'pending_approval',
    scheduledAt: '2026-12-03T15:00:00Z',
    author: '@cerin',
    mediaUrl: SCRIPT_URL,
    tags: ['#launch', 'studio'],
  },
]

const feed = (view: Output<'feed'>['view']): Output<'feed'> => ({
  kind: 'feed',
  title: 'Posts',
  view,
  items,
})

test('status list rows carry a labelled status dot, a value and only web links', () => {
  const output: Output<'status_list'> = {
    kind: 'status_list',
    title: 'Channels',
    items: [
      { id: 'x', label: 'X', status: 'ok', value: '12 posts', url: 'https://x.com/cerin' },
      { id: 'ig', label: 'Instagram', sublabel: 'Token expires Friday', status: 'warn' },
      { id: 'tt', label: 'TikTok', status: 'error', url: SCRIPT_URL },
    ],
  }
  const markup = html(createElement(StatusListView, { output, onAction: () => undefined }))

  assert.match(markup, /aria-label="OK"/)
  assert.match(markup, /aria-label="Needs attention"/)
  assert.match(markup, /aria-label="Failing"/)
  assert.match(markup, /12 posts/)
  assert.match(markup, /Token expires Friday/)
  assert.match(markup, /href="https:\/\/x.com\/cerin"/)
  assert.doesNotMatch(markup, /javascript/)
  // Healthy channels stay quiet; the two that need work offer the fix in place.
  assert.equal((markup.match(/Fix with Bot/g) ?? []).length, 2)
  assert.match(markup, /bg-status-warning\/10/)
  assert.match(markup, /bg-status-danger\/10/)
  assert.doesNotMatch(html(createElement(StatusListView, { output })), /Fix with Bot/)
})

test('an empty status list says so', () => {
  const markup = html(
    createElement(StatusListView, {
      output: { kind: 'status_list', title: 'Channels', items: [] },
    }),
  )

  assert.match(markup, /Nothing to report\./)
})

test('the calendar shows the week with the soonest post first, its platform and status', () => {
  const markup = html(createElement(CalendarView, { items, today: new Date(2026, 11, 2, 12) }))

  assert.ok(markup.indexOf('Behind the scenes reel') < markup.indexOf('Holiday launch thread'))
  assert.match(markup, /<ol/)
  assert.match(markup, /Instagram/)
  assert.match(markup, />X</)
  assert.match(markup, /Needs sign-off/)
  assert.match(markup, /Scheduled/)
  assert.match(markup, /1.2K/)
  assert.match(markup, /tabular-nums/)
  // A media URL that is not a web link renders placeholder art, never the URL.
  assert.doesNotMatch(markup, /<img/)
  assert.doesNotMatch(markup, /javascript/)
})

test('a calendar feed renders the calendar', () => {
  assert.match(
    html(createElement(FeedView, { output: feed('calendar') })),
    /aria-label="Calendar view"/,
  )
})

test('the cards feed keeps reported order and shows authors and tags', () => {
  const markup = html(createElement(FeedView, { output: feed('cards') }))

  assert.equal((markup.match(/<article/g) ?? []).length, 2)
  assert.ok(markup.indexOf('Holiday launch thread') < markup.indexOf('Behind the scenes reel'))
  assert.match(markup, /@cerin/)
  assert.match(markup, /#launch/)
  assert.match(markup, /#studio/)
  assert.match(markup, /href="https:\/\/x.com\/cerin\/status\/2"/)
})

test('the list feed renders dense rows with a machine-readable time', () => {
  const markup = html(createElement(FeedView, { output: feed('list') }))

  assert.equal((markup.match(/<li[ >]/g) ?? []).length, 2)
  assert.match(markup, /<time dateTime="2026-12-05T15:00:00Z"/)
  assert.match(markup, /Studio tour, 30 seconds\./)
})

test('an empty feed says so in every view', () => {
  for (const view of ['calendar', 'cards', 'list', 'media'] as const) {
    const markup = html(
      createElement(FeedView, { output: { kind: 'feed', title: 'Posts', view, items: [] } }),
    )

    assert.match(markup, /Nothing to show yet\./)
  }
})

test('a brief shows its headline, toned highlights, the prose and its sources', () => {
  const output: Output<'brief'> = {
    kind: 'brief',
    title: 'Weekly brief',
    headline: 'Engagement is up 18% this week',
    bodyMarkdown: 'The **reel** carried the week.',
    highlights: [
      { label: 'Engagement', value: '+18%', tone: 'positive' },
      { label: 'Replies waiting', value: '7', tone: 'warn' },
    ],
    sources: [
      { label: 'X analytics', count: 1240, url: 'https://x.com/i/analytics' },
      { label: 'Notes', url: 'file:///tmp/notes' },
    ],
  }
  const markup = html(createElement(BriefView, { output }))

  assert.match(markup, /Engagement is up 18% this week/)
  assert.match(markup, /\+18%/)
  assert.match(markup, /text-status-success/)
  assert.match(markup, /text-status-warning/)
  assert.match(markup, /data-streamdown="strong">reel</)
  assert.match(markup, /X analytics · 1,240/)
  assert.match(markup, /href="https:\/\/x.com\/i\/analytics"/)
  assert.match(markup, /Notes/)
  assert.doesNotMatch(markup, /file:/)
})

test('three or more highlights become an unboxed KPI strip', () => {
  const output: Output<'brief'> = {
    kind: 'brief',
    title: 'Weekly brief',
    bodyMarkdown: 'A steady week.',
    highlights: [
      { label: 'Reach', value: '84K', tone: 'positive' },
      { label: 'Engagement', value: '6.1%' },
      { label: 'Replies waiting', value: '7', tone: 'warn' },
    ],
  }
  const markup = html(createElement(BriefView, { output }))

  assert.match(markup, /<dl/)
  assert.equal((markup.match(/text-\[30px\]/g) ?? []).length, 3)
  assert.match(markup, /<dt[^>]*>Replies waiting<\/dt>/)
  assert.doesNotMatch(markup, /bg-surface-sunken/)
})
