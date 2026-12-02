import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { PanelCard } from './PanelCard'

import type { DashboardPanel, DashboardPanelSnapshot } from './schema'

const snapshot = {
  id: 's1',
  requestedAt: '2026-12-01T12:00:00Z',
  finishedAt: '2026-12-01T12:00:05Z',
  createdAt: '2026-12-01T12:00:05Z',
  status: 'succeeded',
  params: {},
  output: { kind: 'status_list', items: [] },
  provenance: {
    source: 'agent',
    reportedByBotId: 'b1',
    sourceUrls: ['https://x.com/cerin/status/1', 'https://www.instagram.com/p/2'],
  },
} as unknown as DashboardPanelSnapshot

const panel = {
  id: 'p1',
  title: 'Mentions',
  kind: 'status_list',
  sourceMode: 'agent',
  currentSnapshot: snapshot,
  lastSuccessfulSnapshot: snapshot,
} as unknown as DashboardPanel

const noop = () => {}

const render = (botUpdating: boolean) =>
  renderToStaticMarkup(
    createElement(PanelCard, {
      panel,
      teamId: 't1',
      botUpdating,
      onExecute: noop,
      onEdit: noop,
      onDelete: noop,
      onConfigureAlert: noop,
      onAskAgent: noop,
    }),
  )

test('a Bot panel cites its sources as links out, by site', () => {
  const markup = render(false)

  assert.match(markup, /href="https:\/\/x\.com\/cerin\/status\/1"[^>]*target="_blank"/)
  assert.match(markup, />x\.com</)
  assert.match(markup, />instagram\.com</)
  assert.doesNotMatch(markup, /Bot updating/)
})

test('a panel whose Bot was asked to update says so until it reports', () => {
  assert.match(render(true), /role="status"[^>]*>.*Bot updating…/)
})
