import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  agentUpdatePrompt,
  isAgentPanel,
  isAlertable,
  panelActionPrompt,
  provenanceLine,
  sourceLinks,
} from './agentPanel.ts'

import type { DashboardPanel, DashboardPanelSnapshot } from './schema'

const panel = {
  id: 'p1',
  title: 'Content calendar',
  kind: 'feed',
  sourceMode: 'agent',
  agentPrompt: 'List the posts scheduled for the next two weeks.',
} as DashboardPanel

// Built at runtime so the linter's no-script-url rule does not flag the fixture.
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()

test('an agent panel is told what to gather and exactly where to report it', () => {
  const prompt = agentUpdatePrompt(panel, 'd1')

  assert.ok(prompt.startsWith('List the posts scheduled for the next two weeks.'))
  assert.match(prompt, /panel ID "p1"/)
  assert.match(prompt, /dashboard ID "d1"/)
})

test('a button in a panel asks for its request and names the panel to report back to', () => {
  const prompt = panelActionPrompt(panel, 'd1', 'Approve the reel.')

  assert.ok(prompt.startsWith('Approve the reel.'))
  assert.match(prompt, /panel "Content calendar" \(panel ID "p1"\) on dashboard ID "d1"/)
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

test('the provenance line names the reporter and the age', () => {
  const snapshot = {
    createdAt: minutesAgo(5),
    finishedAt: minutesAgo(5),
    provenance: {
      source: 'agent',
      reportedByBotId: 'b1',
      sourceUrls: ['https://x.com/a', 'https://x.com/b'],
    },
  } as DashboardPanelSnapshot

  assert.equal(provenanceLine(snapshot), 'Updated by Bot · 5 mins ago')
  assert.equal(
    provenanceLine({
      ...snapshot,
      provenance: { source: 'agent', reportedByUserId: 'u1', sourceUrls: ['https://x.com/a'] },
    }),
    'Updated by a teammate · 5 mins ago',
  )
  assert.equal(provenanceLine({ ...snapshot, provenance: null }), 'Updated · 5 mins ago')
})

test('cited sources link out under their site name, and only web links survive', () => {
  const snapshot = {
    provenance: {
      source: 'agent',
      sourceUrls: [
        'https://www.instagram.com/p/1',
        'https://x.com/a',
        'https://x.com/b',
        'https://x.com/a',
        SCRIPT_URL,
        'not a url',
      ],
    },
  } as DashboardPanelSnapshot

  assert.deepEqual(sourceLinks(snapshot), [
    { href: 'https://www.instagram.com/p/1', label: 'instagram.com' },
    { href: 'https://x.com/a', label: 'x.com' },
    { href: 'https://x.com/b', label: 'x.com (2)' },
  ])
  assert.deepEqual(sourceLinks({ ...snapshot, provenance: null }), [])
})
