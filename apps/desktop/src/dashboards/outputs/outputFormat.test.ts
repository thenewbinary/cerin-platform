import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  byScheduledTime,
  feedStatus,
  formatLabel,
  formatMetric,
  metricEntries,
  platformLabel,
  safeHref,
  statusListTone,
} from './outputFormat.ts'

// Built at runtime so the linter's no-script-url rule does not flag the fixture.
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

test('safeHref keeps web links and drops every other scheme', () => {
  assert.equal(safeHref('https://x.com/cerin/status/1'), 'https://x.com/cerin/status/1')
  assert.equal(safeHref('http://example.com'), 'http://example.com')
  assert.equal(safeHref(SCRIPT_URL), null)
  assert.equal(safeHref('file:///etc/passwd'), null)
  assert.equal(safeHref(''), null)
  assert.equal(safeHref(undefined), null)
})

test('platformLabel names the networks a Bot reports and passes others through', () => {
  assert.equal(platformLabel('twitter'), 'X')
  assert.equal(platformLabel('X'), 'X')
  assert.equal(platformLabel('ig'), 'Instagram')
  assert.equal(platformLabel('tiktok'), 'TikTok')
  assert.equal(platformLabel('Threads'), 'Threads')
  assert.equal(platformLabel(undefined), null)
})

test('feedStatus gives each workflow state its tone and sentence-cases unknown ones', () => {
  assert.deepEqual(feedStatus('pending_approval'), { label: 'Needs sign-off', tone: 'attention' })
  assert.deepEqual(feedStatus('needs_sign_off'), { label: 'Needs sign-off', tone: 'attention' })
  assert.equal(feedStatus('published')?.tone, 'success')
  assert.equal(feedStatus('FAILED')?.tone, 'danger')
  assert.deepEqual(feedStatus('in_review'), { label: 'In review', tone: 'neutral' })
  assert.equal(feedStatus(undefined), null)
})

test('statusListTone maps the four statuses', () => {
  assert.equal(statusListTone('ok'), 'success')
  assert.equal(statusListTone('warn'), 'warning')
  assert.equal(statusListTone('error'), 'danger')
  assert.equal(statusListTone('pending'), 'muted')
})

test('metrics are compact, labelled from their keys, and capped', () => {
  assert.equal(formatMetric(1200), '1.2K')
  assert.equal(formatMetric('4.1%'), '4.1%')
  assert.deepEqual(metricEntries({ likes: 1200, link_clicks: 87, a: 1, b: 2, c: 3 }, 2), [
    { key: 'likes', label: 'likes', value: '1.2K' },
    { key: 'link_clicks', label: 'link clicks', value: '87' },
  ])
  assert.deepEqual(metricEntries(undefined), [])
})

test('byScheduledTime puts the soonest first and undated items last, in order', () => {
  const sorted = byScheduledTime([
    { id: 'undated-1' },
    { id: 'later', scheduledAt: '2026-12-09T10:00:00Z' },
    { id: 'undated-2' },
    { id: 'sooner', publishedAt: '2026-12-03T10:00:00Z' },
  ])

  assert.deepEqual(
    sorted.map((item) => item.id),
    ['sooner', 'later', 'undated-1', 'undated-2'],
  )
})

test('open formats and newer networks read cleanly, and unknown ones pass through', () => {
  assert.equal(formatLabel('newsletter'), 'Newsletter')
  assert.equal(formatLabel('Carousel'), 'Carousel')
  assert.equal(formatLabel('livestream'), 'livestream')
  assert.equal(platformLabel('threads'), 'Threads')
  assert.equal(platformLabel('bluesky'), 'Bluesky')
  assert.equal(platformLabel('bsky'), 'Bluesky')
  assert.equal(platformLabel('product_hunt'), 'Product Hunt')
  assert.equal(platformLabel('mastodon'), 'mastodon')
})

test('labels never resolve to Object.prototype members', () => {
  assert.equal(formatLabel('constructor'), 'constructor')
  assert.equal(formatLabel('__proto__'), '__proto__')
  assert.equal(formatLabel('toString'), 'toString')
  assert.equal(platformLabel('constructor'), 'constructor')
  assert.equal(platformLabel('__proto__'), '__proto__')
  assert.equal(platformLabel('toString'), 'toString')
  assert.deepEqual(feedStatus('constructor'), { label: 'Constructor', tone: 'neutral' })
})
