import assert from 'node:assert/strict'
import test from 'node:test'

import { starterInstructions } from './starter-instructions.ts'

const base = { locale: 'en', connectorNames: ['Linear'], template: 'TEMPLATE' }

test('a Bot on the free computer hears about the starter Box and its trial', () => {
  const text = starterInstructions({ ...base, agentRuntime: 'opencode' })

  assert.match(text, /temporary starter Box with free AI trial credit/)
  assert.match(text, /continue beyond the trial/)
  assert.match(text, /Connector interests: Linear\./)
  assert.match(text, /TEMPLATE/)
})

for (const agentRuntime of ['claude-code', 'codex']) {
  test(`a Bot on the user's own ${agentRuntime} hears nothing of a Box or a trial`, () => {
    const text = starterInstructions({ ...base, agentRuntime })

    assert.doesNotMatch(text, /\bBox\b|trial|credit/i)
    assert.match(text, /Connector interests: Linear\./)
    assert.match(text, /small read-only task/)
    assert.match(text, /TEMPLATE/)
  })
}

test('the language note follows the onboarding locale', () => {
  assert.match(starterInstructions({ ...base, locale: 'zh-TW', agentRuntime: 'codex' }), /繁體中文/)
  assert.match(
    starterInstructions({ ...base, locale: 'ja', agentRuntime: 'opencode' }),
    /The user selected Japanese/,
  )
})

test('a standard Bot gets no working-style guidance', () => {
  assert.doesNotMatch(starterInstructions({ ...base, agentRuntime: 'codex' }), /Working style/)
})

test('each working style adds its standing guidance after the template', () => {
  const coordinate = starterInstructions({ ...base, agentRuntime: 'codex', starter: 'coordinate' })

  assert.match(coordinate, /TEMPLATE\n\nWorking style: Coordinate\./)
  for (const tool of ['create_thread', 'list_tasks', 'report_task'])
    assert.match(coordinate, new RegExp(tool))

  const autonomous = starterInstructions({ ...base, agentRuntime: 'codex', starter: 'autonomous' })

  for (const skill of ['triggers', 'cerin-boards', 'social-publish', 'content-pipeline'])
    assert.match(autonomous, new RegExp(skill))
  assert.match(autonomous, /request_user_decision/)
  assert.match(autonomous, /explore-and-dream/)

  const ceo = starterInstructions({ ...base, agentRuntime: 'opencode', starter: 'ceo' })

  assert.match(ceo, /ceo-factory/)
  assert.match(ceo, /Business Operating Board/)
  assert.match(ceo, /office-hours/)
  assert.match(ceo, /never wait for a slash command/)
  assert.match(ceo, /temporary starter Box/, 'the onboarding note still follows')
})
