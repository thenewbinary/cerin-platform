import assert from 'node:assert/strict'
import test from 'node:test'

import { homePanelState, homeWorkState, nextHomeTriggers } from './businessHomeModel.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { DashboardPanel } from '../../dashboards/schema.ts'

const now = Date.parse('2026-11-28T15:00:00Z')
const task = { activitySeq: 2 } as AgentConversation

test('idle, failed and disconnected tasks are never called completed', () => {
  assert.equal(homeWorkState(task), 'idle')
  assert.equal(homeWorkState(task, { state: 'idle' }), 'recent')
  assert.equal(homeWorkState(task, { state: 'idle', phase: 'failed' }), 'attention')
  assert.equal(homeWorkState(task, { state: 'disconnected' }), 'attention')
  assert.equal(homeWorkState(task, { state: 'active', phase: 'resume_disconnected' }), 'attention')
  assert.equal(homeWorkState(task, { state: 'active', phase: 'thinking' }), 'running')
})

test('background work and open user decisions retain their actual state', () => {
  assert.equal(
    homeWorkState(task, { state: 'idle', schemaVersion: 2, phase: 'background_tools' }),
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
    ),
    'waiting',
  )
})

test('a failed or running refresh does not silently show an old successful graph', () => {
  const snapshot = {
    scriptVersion: 1,
    status: 'complete',
    requestedAt: new Date(now).toISOString(),
    finishedAt: new Date(now).toISOString(),
    output: { kind: 'scalar', value: 12 },
  }
  const panel = {
    scriptVersion: 1,
    currentSnapshot: snapshot,
    lastSuccessfulSnapshot: snapshot,
  } as DashboardPanel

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
