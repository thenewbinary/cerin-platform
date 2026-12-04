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
const { BotRuntimeSection, GeneralPage } = await import('./EditBotPages')

const render = (user: { id: string } | null, element: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(
    createElement(CurrentUserContext.Provider, { value: user as never }, element),
  )
const runtime = (user: { id: string } | null) =>
  render(
    user,
    createElement(BotRuntimeSection, { teamId: 'team-1', sessionId: 'bot-1', name: 'Pip' }),
  )

test('the runtime section offers the Bot runtime as a row picker, outside Save', () => {
  const html = runtime({ id: 'me' })

  assert.match(html, /role="group" aria-label="Runtime"/)
  assert.match(html, /data-runtime-row="true">Codex</)
  assert.match(html, /Not part of Save: picking another runtime moves Pip there right away\./)
  assert.deepEqual(controls[0]?.slice(0, 3), ['team-1', 'bot-1', true])
})

test('the General page, which Save submits, holds no runtime picker', () => {
  const html = render(
    { id: 'me' },
    createElement(GeneralPage, {
      name: 'Pip',
      onNameChange: () => undefined,
      avatar: '30-ops.png',
      onAvatarChange: () => undefined,
      background: 'none',
      onBackgroundChange: () => undefined,
    }),
  )

  assert.doesNotMatch(html, /aria-label="Runtime"/)
})

test('without a signed-in user there is no runtime picker', () => {
  assert.doesNotMatch(runtime(null), /aria-label="Runtime"/)
})
