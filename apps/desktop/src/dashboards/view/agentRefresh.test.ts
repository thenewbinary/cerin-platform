import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  AGENT_POLL_MS,
  agentPollInterval,
  PENDING_POLL_MS,
  PENDING_TIMEOUT_MS,
  prunePending,
} from './agentRefresh.ts'

import type { DashboardPanel, DashboardPanelSnapshot } from '../schema'

const T0 = Date.parse('2026-12-01T12:00:00.000Z')

function panel(
  id: string,
  requestedAt: string | null,
  sourceMode: DashboardPanel['sourceMode'] = 'agent',
): DashboardPanel {
  return {
    id,
    sourceMode,
    currentSnapshot: requestedAt ? ({ requestedAt } as DashboardPanelSnapshot) : null,
  } as DashboardPanel
}

test('a panel stays pending until its Bot reports a newer snapshot', () => {
  const pending = new Map([['p1', { since: T0, requestedAt: '2026-12-01T11:00:00.000Z' }]])

  assert.equal(
    prunePending(pending, [panel('p1', '2026-12-01T11:00:00.000Z')], T0 + 5_000),
    pending,
  )
  assert.equal(prunePending(pending, [panel('p1', '2026-12-01T12:00:03.000Z')], T0 + 5_000).size, 0)
})

test('a panel with no report yet is resolved by its first one', () => {
  const pending = new Map([['p1', { since: T0, requestedAt: null }]])

  assert.equal(prunePending(pending, [panel('p1', null)], T0 + 1_000).size, 1)
  assert.equal(prunePending(pending, [panel('p1', '2026-12-01T12:00:01.000Z')], T0 + 1_000).size, 0)
})

test('a panel stops waiting after the timeout, or once it is deleted', () => {
  const pending = new Map([['p1', { since: T0, requestedAt: null }]])

  assert.equal(prunePending(pending, [panel('p1', null)], T0 + PENDING_TIMEOUT_MS).size, 0)
  assert.equal(prunePending(pending, [], T0 + 1_000).size, 0)
})

test('only a page with a Bot-filled panel polls, faster while a Bot is asked', () => {
  assert.equal(agentPollInterval([panel('p1', null, 'script')], 0), null)
  assert.equal(agentPollInterval([panel('p1', null)], 0), AGENT_POLL_MS)
  assert.equal(agentPollInterval([panel('p1', null)], 1), PENDING_POLL_MS)
})
