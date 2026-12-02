import assert from 'node:assert/strict'
import { test } from 'node:test'

import { agentUpdatePrompt, isAgentPanel, isAlertable, provenanceLine } from './agentPanel.ts'

import type { DashboardPanel, DashboardPanelSnapshot } from './schema'

const panel = {
  id: 'p1',
  title: 'Content calendar',
  kind: 'feed',
  sourceMode: 'agent',
  agentPrompt: 'List the posts scheduled for the next two weeks.',
} as DashboardPanel

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()

test('an agent panel is told what to gather and exactly where to report it', () => {
  const prompt = agentUpdatePrompt(panel, 'd1')

  assert.ok(prompt.startsWith('List the posts scheduled for the next two weeks.'))
  assert.match(prompt, /panel ID "p1"/)
  assert.match(prompt, /dashboard ID "d1"/)
})

test('a panel without its own prompt asks for the latest data by title', () => {
  const prompt = agentUpdatePrompt({ ...panel, agentPrompt: '  ' }, 'd1')

  assert.ok(prompt.startsWith('Gather the latest data for "Content calendar".'))
})

test('only agent panels skip the script, and only numeric kinds take alerts', () => {
  assert.equal(isAgentPanel(panel), true)
  assert.equal(isAgentPanel({ ...panel, sourceMode: 'script' }), false)
  assert.equal(isAgentPanel({ ...panel, sourceMode: undefined }), false)
  assert.equal(isAlertable(panel), false)
  assert.equal(isAlertable({ ...panel, kind: 'scalar' }), true)
})

test('the provenance line names the reporter, the age and the source count', () => {
  const snapshot = {
    createdAt: minutesAgo(5),
    finishedAt: minutesAgo(5),
    provenance: {
      source: 'agent',
      reportedByBotId: 'b1',
      sourceUrls: ['https://x.com/a', 'https://x.com/b'],
    },
  } as DashboardPanelSnapshot

  assert.equal(provenanceLine(snapshot), 'Updated by Bot · 5 mins ago · 2 sources')
  assert.equal(
    provenanceLine({
      ...snapshot,
      provenance: { source: 'agent', reportedByUserId: 'u1', sourceUrls: ['https://x.com/a'] },
    }),
    'Updated by a teammate · 5 mins ago · 1 source',
  )
  assert.equal(provenanceLine({ ...snapshot, provenance: null }), 'Updated · 5 mins ago')
})
