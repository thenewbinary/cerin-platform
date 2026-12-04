import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const controls: unknown[][] = []

mock.module('../channels/useBotRuntimeControl', () => ({
  useBotRuntimeControl: (...args: unknown[]) => {
    controls.push(args)

    return { value: { id: 'rt-codex', provider: 'codex', label: 'Codex' } }
  },
}))
mock.module('./panel/RuntimeSelector', () => ({
  RuntimeSelector: ({ asRow, value }: { asRow?: boolean; value: { label: string } }) =>
    createElement('div', { 'data-runtime-row': String(asRow) }, value.label),
}))
mock.module('./AgentAvatarGrid', () => ({ AgentAvatarGrid: () => null }))
mock.module('./BotAvatarImage', () => ({ BotAvatarImage: () => null }))

const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { GeneralPage } = await import('./EditBotPages')

const page = (user: { id: string } | null) =>
  renderToStaticMarkup(
    createElement(
      CurrentUserContext.Provider,
      { value: user as never },
      createElement(GeneralPage, {
        teamId: 'team-1',
        sessionId: 'bot-1',
        savedName: 'Pip',
        name: 'Pip',
        onNameChange: () => undefined,
        avatar: '30-ops.png',
        onAvatarChange: () => undefined,
        background: 'none',
        onBackgroundChange: () => undefined,
      }),
    ),
  )

test('the General page offers the Bot runtime as a row picker for its owner', () => {
  const html = page({ id: 'me' })

  assert.match(html, /role="group" aria-label="Runtime"/)
  assert.match(html, /data-runtime-row="true">Codex</)
  assert.match(html, /Picking another runtime moves Pip there right away\./)
  assert.deepEqual(controls[0]?.slice(0, 3), ['team-1', 'bot-1', true])
})

test('without a signed-in user there is no runtime picker', () => {
  assert.doesNotMatch(page(null), /aria-label="Runtime"/)
})
