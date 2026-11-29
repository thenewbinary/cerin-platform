import assert from 'node:assert/strict'
import test from 'node:test'

import {
  RECENT_REPLY_MS,
  homeActivitySummary,
  homeBriefingDraft,
  homeBusinessPanels,
  homeLocalDate,
  homeRememberPeriod,
  homeStoredPeriod,
  homeZoneDate,
  homePanelState,
  homeWorkState,
  nextHomeTriggers,
} from './businessHomeModel.ts'
import { homeSources, oldestCheck } from './businessHomeSources.ts'
import { homeUpcoming } from './businessHomeUpcoming.ts'

import type { HomeRead } from './businessHomeModel.ts'
import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { CerinDashboardDetail, DashboardPanel } from '../../dashboards/schema.ts'

const now = Date.parse('2026-11-28T15:00:00Z')
const task = {
  activitySeq: 2,
  lastActiveAt: new Date(now - 60_000).toISOString(),
} as AgentConversation

test('idle, failed and disconnected tasks are never called completed', () => {
  assert.equal(homeWorkState(task, undefined, now), 'idle')
  assert.equal(homeWorkState(task, { state: 'idle' }, now), 'recent')
  assert.equal(homeWorkState(task, { state: 'idle', phase: 'failed' }, now), 'attention')
  assert.equal(homeWorkState(task, { state: 'disconnected' }, now), 'attention')
  assert.equal(
    homeWorkState(task, { state: 'active', phase: 'resume_disconnected' }, now),
    'attention',
  )
  assert.equal(homeWorkState(task, { state: 'active', phase: 'thinking' }, now), 'running')
})

test('a reply older than a day is history, not recent work', () => {
  const old = { ...task, lastActiveAt: new Date(now - RECENT_REPLY_MS - 1).toISOString() }

  assert.equal(homeWorkState(old, { state: 'dormant' }, now), 'idle')
  assert.equal(homeWorkState({ ...task, lastActiveAt: 'never' }, { state: 'idle' }, now), 'idle')
  assert.equal(
    homeWorkState(
      { ...task, lastActiveAt: new Date(now - RECENT_REPLY_MS + 1).toISOString() },
      { state: 'dormant' },
      now,
    ),
    'recent',
  )
})

test('background work and open user decisions retain their actual state', () => {
  assert.equal(
    homeWorkState(task, { state: 'idle', schemaVersion: 2, phase: 'background_tools' }, now),
    'running',
  )
  assert.equal(
    homeWorkState(
      {
        ...task,
        inputRequests: [
          {
            id: 'question',
            category: 'question',
            question: 'Choose',
            status: 'open',
            askedAt: new Date(now).toISOString(),
          },
        ],
      },
      { state: 'active' },
      now,
    ),
    'waiting',
  )
})

const snapshot = {
  scriptVersion: 1,
  status: 'complete',
  requestedAt: new Date(now).toISOString(),
  finishedAt: new Date(now).toISOString(),
  output: { kind: 'scalar', value: 12 },
}
const panel = {
  id: 'p',
  title: 'Revenue',
  kind: 'chart',
  scriptVersion: 1,
  currentSnapshot: snapshot,
  lastSuccessfulSnapshot: snapshot,
} as DashboardPanel

test('a failed or running refresh does not silently show an old successful graph', () => {
  assert.equal(homePanelState(panel, now).state, 'current')
  assert.equal(homePanelState(panel, now + 61 * 60_000).state, 'stale')
  assert.deepEqual(
    homePanelState(
      { ...panel, currentSnapshot: { ...panel.currentSnapshot!, status: 'failed' } },
      now,
    ),
    { state: 'failed', snapshot: null },
  )
  assert.deepEqual(
    homePanelState(
      { ...panel, currentSnapshot: { ...panel.currentSnapshot!, status: 'running' } },
      now,
    ),
    { state: 'running', snapshot: null },
  )
  assert.equal(homePanelState({ ...panel, currentSnapshot: null }, now).snapshot, null)
  assert.equal(homePanelState({ ...panel, scriptVersion: 2 }, now).snapshot, null)
})

test('scheduled work excludes disabled, expired, invalid and overdue triggers', () => {
  const base = {
    enabled: true,
    triggerType: 'cron',
    nextRunAt: new Date(now + 60_000).toISOString(),
  } as AgentTrigger
  const triggers = [
    { ...base, id: 'ok' },
    { ...base, id: 'disabled', enabled: false },
    { ...base, id: 'invalid', executionAuthorizationStatus: 'invalid' as const },
    { ...base, id: 'expired', expiresAt: new Date(now - 1).toISOString() },
    { ...base, id: 'past', nextRunAt: new Date(now - 1).toISOString() },
    { ...base, id: 'bad-date', nextRunAt: 'invalid' },
  ]

  assert.deepEqual(
    nextHomeTriggers(triggers, now).map((row) => row.id),
    ['ok'],
  )
})

const ok = <T>(data: T, at = now): HomeRead<T> => ({
  data,
  isError: false,
  isPending: false,
  dataUpdatedAt: at,
})
const failed = <T>(data?: T, at = 0): HomeRead<T> => ({
  data,
  isError: true,
  isPending: false,
  dataUpdatedAt: at,
})
const detail = (id: string, panels: DashboardPanel[]) =>
  ({ dashboard: { id, name: id }, panels }) as unknown as CerinDashboardDetail

test('a mixed refresh keeps every failed source identifiable, with its own time', () => {
  const broken = {
    ...panel,
    id: 'broken',
    title: 'Cash flow',
    currentSnapshot: {
      ...snapshot,
      status: 'failed',
      output: null,
      error: { kind: 'not_connected', message: 'Not connected: Mercury' },
    },
  } as DashboardPanel
  const sources = homeSources({
    now,
    dashboards: ok([]),
    details: [
      {
        dashboard: { id: 'finance', name: 'Finance' },
        read: ok(detail('finance', [panel, broken])),
      },
      { dashboard: { id: 'audience', name: 'Audience' }, read: failed() },
    ],
    accounts: [
      { id: 'a1', label: 'Prod' },
      { id: 'a2', label: 'Lab' },
    ],
    servers: [ok([], now - 5_000), failed(undefined, now - 600_000)],
    connectors: ok({}),
    monitoring: ok({
      rows: [],
      providerErrors: [
        { provider: 'grafana', integrationId: 'g', integrationLabel: 'Grafana', message: 'x' },
      ],
    }),
    calendar: ok({
      sources: [
        { id: 'c1', account: 'me@example.com', state: 'failed', checkedAt: null, events: [] },
      ],
      hasMoreAccounts: false,
    }),
    triggers: ok([]),
    sessions: ok([]),
    inbox: ok([]),
    activity: { isError: false, isPending: true, dataUpdatedAt: 0 },
  })
  const problems = sources.filter((source) => source.state === 'failed')

  assert.deepEqual(
    problems.map((source) => [source.id, source.reason]),
    [
      ['panel:broken', 'not_connected'],
      ['dashboard:audience', 'read'],
      ['hetzner:a2', 'read'],
      ['monitoring:grafana:g', 'check'],
      ['calendar:c1', 'check'],
    ],
  )
  assert.deepEqual(problems[1].target, { kind: 'dashboard', id: 'audience', name: 'Audience' })
  assert.deepEqual(problems[2].target, { kind: 'hetzner', accountId: 'a2' })
  // The failed account keeps its previous success time; it is not the aggregate's.
  assert.equal(problems[2].checkedAt, now - 600_000)
  assert.equal(sources.find((s) => s.id === 'hetzner:a1')?.checkedAt, now - 5_000)
  assert.equal(sources.find((s) => s.id === 'activity')?.state, 'loading')
  // The calendar contract says only "failed": no sign-in diagnosis, but the way to Connectors stays.
  assert.deepEqual(problems[4].target, { kind: 'connectors' })
  assert.equal(problems[4].checkedAt, null)
  // Freshness claims the oldest answer among sources that answered, never a failed one's.
  assert.equal(oldestCheck(sources.filter((s) => s.group === 'services')), now - 5_000)
})

test('business panels lead with verified charts and name unreadable dashboards', () => {
  const stale = {
    ...panel,
    id: 'stale',
    currentSnapshot: { ...snapshot, finishedAt: new Date(now - 2 * 60 * 60_000).toISOString() },
  } as DashboardPanel
  const value = { ...panel, id: 'value', kind: 'scalar' } as DashboardPanel
  const result = homeBusinessPanels(
    [
      { dashboard: { id: 'a', name: 'A' }, read: ok(detail('a', [stale, panel, value])) },
      {
        dashboard: { id: 'b', name: 'B' },
        read: failed(detail('b', [{ ...panel, id: 'cached' } as DashboardPanel]), now - 1),
      },
      { dashboard: { id: 'c', name: 'C' }, read: failed() },
    ],
    now,
  )

  assert.deepEqual(
    result.charts.map((item) => [item.panel.id, item.reading.state]),
    [
      ['p', 'current'],
      ['stale', 'stale'],
      ['cached', 'failed'],
    ],
  )
  // A failed dashboard read never shows its earlier chart as current.
  assert.equal(result.charts[2].reading.snapshot, null)
  assert.deepEqual(
    result.values.map((item) => item.panel.id),
    ['value'],
  )
  assert.deepEqual(result.unreadable, [{ id: 'c', name: 'C' }])
})

test('upcoming work keeps each owner and source, and is never cut short', () => {
  const at = new Date(now + 60 * 60_000).toISOString()
  const base = { enabled: true, triggerType: 'cron', nextRunAt: at } as AgentTrigger
  const bot = { sessionId: 'ops', title: 'Ops' } as AgentConversation
  const items = homeUpcoming(
    [
      { ...base, id: 's1', name: 'Health sweep', targetSessionId: 'ops' },
      { ...base, id: 's2', name: 'Cash review', targetSessionId: 'gone' },
      { ...base, id: 's3', name: 'Unbound' },
      ...Array.from({ length: 5 }, (_, i) => ({
        ...base,
        id: `x${String(i)}`,
        name: 'More',
        targetSessionId: 'ops',
      })),
    ],
    {
      sources: [
        {
          id: 'c',
          account: 'me@example.com',
          state: 'current',
          checkedAt: null,
          events: [
            {
              id: 'e',
              title: 'Planning',
              start: new Date(now + 30 * 60_000).toISOString(),
              end: null,
              allDay: false,
              url: null,
              account: 'me@example.com',
            },
          ],
        },
      ],
      hasMoreAccounts: false,
    },
    (id) =>
      id === 'ops' ? { kind: 'bot', id: 'ops', name: 'Ops', row: bot } : { kind: 'unknown' },
    now,
  )

  assert.equal(items.length, 9)
  assert.deepEqual(
    items.slice(0, 4).map((item) => [item.title, item.source, item.ownerKey, item.sessionId]),
    [
      ['Planning', 'calendar', 'you', undefined],
      ['Health sweep', 'schedule', 'ops', 'ops'],
      ['Cash review', 'schedule', 'unknown', 'gone'],
      ['Unbound', 'schedule', 'unknown', undefined],
    ],
  )
})

test('the briefing draft carries the period, sources and open decisions', () => {
  const draft = homeBriefingDraft({
    period: '7d',
    sources: ['Finance', 'Calendar', 'Finance'],
    unavailable: ['Hetzner · Lab'],
    decisions: ['Approve the storage plan?'],
    intro: (days) => `Brief ${days}`,
    sourcesLine: (list) => `Sources: ${list}`,
    unavailableLine: (list) => `Failed: ${list}`,
    decisionsLine: (list) => `Decisions: ${list}`,
  })

  assert.equal(
    draft,
    'Brief 7\nSources: Finance; Calendar\nFailed: Hetzner · Lab\nDecisions: "Approve the storage plan?"',
  )
})

test('activity summary reports observed days and never a period total', () => {
  const summary = homeActivitySummary([
    { date: '2026-11-27', active: 3 },
    { date: '2026-11-28', active: 0 },
    { date: '2026-11-29', active: 3 },
  ])

  assert.ok(summary)
  assert.deepEqual(summary.latest, { date: '2026-11-29', active: 3 })
  // Equally busy days: the most recent one.
  assert.deepEqual(summary.busiest, { date: '2026-11-29', active: 3 })
  assert.equal(summary.activeDays, 2)
  assert.equal(summary.days, 3)
  assert.equal(summary.first, '2026-11-27')
  assert.equal(summary.allZero, false)
  assert.ok(!('total' in summary), 'daily counts are not summed')
})

test('a successful all-zero read is zero activity, not missing data', () => {
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: `2026-11-2${String(i + 3)}`,
    active: 0,
  }))
  const summary = homeActivitySummary(days)

  assert.ok(summary)
  assert.equal(summary.allZero, true)
  assert.equal(summary.busiest, null)
  assert.equal(summary.days, 7)
  assert.equal(homeActivitySummary([]), null)
})

test('activity summary ignores values that are not counts', () => {
  const summary = homeActivitySummary([
    { date: '2026-11-28', active: Number.NaN },
    { date: '2026-11-29', active: Number.POSITIVE_INFINITY },
    { date: '2026-11-30', active: 2 },
  ])

  assert.ok(summary)
  assert.equal(summary.days, 1)
  assert.deepEqual(summary.latest, { date: '2026-11-30', active: 2 })
})

test('the local day matches the activity read format', () => {
  assert.equal(homeLocalDate(new Date(2026, 0, 5, 23, 59).getTime()), '2026-01-05')
  assert.equal(homeLocalDate(new Date(2026, 10, 29, 0, 0).getTime()), '2026-11-29')
})

test('the read zone decides which day is today, across midnight and daylight saving', () => {
  // 03:30 UTC on Nov 30 is still Nov 29 in New York but already Nov 30 in Tokyo.
  const late = Date.UTC(2026, 10, 30, 3, 30)

  assert.equal(homeZoneDate(late, 'America/New_York'), '2026-11-29')
  assert.equal(homeZoneDate(late, 'Asia/Tokyo'), '2026-11-30')
  // Either side of New York's midnight.
  assert.equal(homeZoneDate(Date.UTC(2026, 10, 30, 4, 59, 59), 'America/New_York'), '2026-11-29')
  assert.equal(homeZoneDate(Date.UTC(2026, 10, 30, 5, 0, 0), 'America/New_York'), '2026-11-30')
  // Daylight saving ends Nov 1: midnight is 04:00 UTC (EDT), and the repeated 1 a.m. stays Nov 1.
  assert.equal(homeZoneDate(Date.UTC(2026, 10, 1, 3, 59), 'America/New_York'), '2026-10-31')
  assert.equal(homeZoneDate(Date.UTC(2026, 10, 1, 4, 0), 'America/New_York'), '2026-11-01')
  assert.equal(homeZoneDate(Date.UTC(2026, 10, 1, 5, 30), 'America/New_York'), '2026-11-01')
  assert.equal(homeZoneDate(Date.UTC(2026, 10, 1, 6, 30), 'America/New_York'), '2026-11-01')
  // Daylight saving starts Mar 8: 02:00 is skipped, the date does not move.
  assert.equal(homeZoneDate(Date.UTC(2026, 2, 8, 7, 30), 'America/New_York'), '2026-03-08')
  assert.equal(homeZoneDate(Date.UTC(2026, 2, 8, 4, 59), 'America/New_York'), '2026-03-07')
})

test('an unknown or missing zone gives no today rather than a guess', () => {
  const at = Date.UTC(2026, 10, 29, 12)

  assert.equal(homeZoneDate(at, 'Not/A_Zone'), null)
  assert.equal(homeZoneDate(at, ''), null)
  assert.equal(homeZoneDate(at, undefined), null)
  assert.equal(homeZoneDate(Number.NaN, 'UTC'), null)
  assert.equal(homeZoneDate(at, 'UTC'), '2026-11-29')
})

test('Home opens on 7 days and keeps a range the member picked', () => {
  const saved = new Map<string, string>()
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  }

  assert.equal(homeStoredPeriod(storage), '7d')
  homeRememberPeriod('30d', storage)
  assert.equal(homeStoredPeriod(storage), '30d')
  homeRememberPeriod('7d', storage)
  assert.equal(homeStoredPeriod(storage), '7d')
  // Unreadable storage never breaks Home.
  const broken = {
    getItem: () => {
      throw new Error('denied')
    },
    setItem: () => {
      throw new Error('denied')
    },
  }

  assert.equal(homeStoredPeriod(broken), '7d')
  assert.doesNotThrow(() => homeRememberPeriod('30d', broken))
})
