import assert from 'node:assert/strict'
import test from 'node:test'

import {
  filterHomeQuestions,
  filterHomeRows,
  filterHomeTriggers,
  homeRememberScope,
  homeScopeId,
  homeScopes,
  homeStoredScope,
} from './businessHomeScope.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { InboxQuestion } from '../inbox/inboxItems.ts'

const row = (sessionId: string, title: string, extra: Partial<AgentConversation> = {}) =>
  ({ sessionId, title, updatedAt: '2026-12-01T12:00:00Z', ...extra }) as AgentConversation
const bots = new Set(['growth', 'ops', 'unnamed', 'archived'])
const isBot = (r: AgentConversation) => bots.has(r.sessionId)
const rows = [
  row('growth', 'Growth'),
  row('ops', 'Ops'),
  row('unnamed', '  '),
  row('archived', 'Old venture', { archivedAt: '2026-11-01T00:00:00Z' }),
  row('reel', 'Cut the launch reel', { parentSessionId: 'growth' }),
  row('backup', 'Rotate backups', { parentSessionId: 'ops' }),
  row('loose', 'A chat of its own'),
]

test('scopes are All and each named, live Bot, and only once there are two', () => {
  assert.deepEqual(
    homeScopes(rows, isBot).map((scope) => scope.id),
    ['all', 'growth', 'ops'],
  )
  assert.deepEqual(homeScopes([row('growth', 'Growth'), row('unnamed', '')], isBot), [])
  assert.deepEqual(homeScopes([row('reel', 'Cut the launch reel')], isBot), [])
})

test('a stored scope is kept per team and falls back to All once its Bot is gone', () => {
  const store = new Map<string, string>()
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  }

  homeRememberScope('team-a', 'ops', storage)
  assert.equal(store.get('cerin.home.scope.team-a'), 'ops')
  assert.equal(homeStoredScope('team-a', storage), 'ops')
  assert.equal(homeStoredScope('team-b', storage), null)

  const scopes = homeScopes(rows, isBot)

  assert.equal(homeScopeId('ops', scopes), 'ops')
  assert.equal(homeScopeId('deleted-bot', scopes), 'all')
  assert.equal(homeScopeId(null, scopes), 'all')
  assert.equal(homeScopeId('ops', []), 'all', 'no bar, no scope')

  const broken = {
    getItem: () => {
      throw new Error('denied')
    },
    setItem: () => {
      throw new Error('denied')
    },
  }

  assert.equal(homeStoredScope('team-a', broken), null)
  assert.doesNotThrow(() => homeRememberScope('team-a', 'ops', broken))
})

test('rows narrow to the Bot and its tasks', () => {
  assert.equal(filterHomeRows(rows, 'all'), rows)
  assert.deepEqual(
    filterHomeRows(rows, 'growth').map((r) => r.sessionId),
    ['growth', 'reel'],
  )
})

test('decisions narrow to those asked by the Bot or its tasks', () => {
  const ask = (id: string, conversation: AgentConversation, bot?: AgentConversation) =>
    ({
      conversation,
      bot,
      request: { id, category: 'approval', question: id, askedAt: '2026-12-01T12:00:00Z' },
    }) as InboxQuestion
  const questions = [
    ask('from-bot', rows[0]),
    ask('from-task', rows[4], rows[0]),
    // A listing row without the parent field, filed by the sidebar's chats.
    ask('from-listing', row('reel', 'Cut the launch reel')),
    ask('from-ops', rows[5], rows[1]),
    ask('loose', rows[6]),
  ]

  assert.equal(filterHomeQuestions(questions, 'all', rows), questions)
  assert.equal(filterHomeQuestions(null, 'growth', rows), null)
  assert.deepEqual(
    filterHomeQuestions(questions, 'growth', rows)?.map((q) => q.request.id),
    ['from-bot', 'from-task', 'from-listing'],
  )
})

test('schedules narrow to those delivered into or set up from the Bot or its tasks', () => {
  const trigger = (id: string, extra: Partial<AgentTrigger>) => ({ id, ...extra }) as AgentTrigger
  const triggers = [
    trigger('daily-post', { targetSessionId: 'growth' }),
    trigger('reel-check', { sourceContext: { sessionId: 'reel' } }),
    trigger('backup', { targetSessionId: 'backup' }),
    trigger('unowned', {}),
  ]

  assert.equal(filterHomeTriggers(triggers, 'all', rows), triggers)
  assert.deepEqual(
    filterHomeTriggers(triggers, 'growth', rows).map((t) => t.id),
    ['daily-post', 'reel-check'],
  )
})
