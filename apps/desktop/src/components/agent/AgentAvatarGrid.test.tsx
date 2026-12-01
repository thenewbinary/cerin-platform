import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import type { BotAvatarFile } from '../../lib/botAvatars'

const { AgentAvatarGrid } = await import('./AgentAvatarGrid')

test('the six roles fill the first row of six; arrows and Home/End follow that order', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const picked: string[] = []
  const render = (value?: BotAvatarFile) =>
    act(() =>
      root.render(
        createElement(AgentAvatarGrid, {
          value,
          onChange: (file) => picked.push(file),
          onPreview: () => undefined,
        }),
      ),
    )
  const press = (key: string) =>
    act(() => {
      container
        .querySelector('[role="radiogroup"]')
        ?.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true }))
    })

  await render()
  const group = container.querySelector<HTMLElement>('[role="radiogroup"]')

  assert.match(group?.getAttribute('style') ?? '', /repeat\(6, 2\.5rem\)/)
  const radios = [...container.querySelectorAll('[role="radio"]')]

  assert.equal(radios.length, 35)
  assert.deepEqual(
    radios.slice(0, 7).map((radio) => radio.getAttribute('aria-label')),
    ['Ops', 'Finance', 'Marketing', 'Product', 'Assistant', 'Research', 'Vermeer girl'],
  )
  assert.equal(radios[0]?.getAttribute('tabindex'), '0')
  assert.match(radios[0]?.innerHTML ?? '', /src="\/bot-avatars\/30-ops\.png"/)

  // A saved character reopens selected in its own tile, wherever the roles moved it.
  await render('05-rembrandt.svg')
  const selected = container.querySelector('[aria-checked="true"]')

  assert.equal(selected?.getAttribute('aria-label'), 'Rembrandt')
  assert.equal(selected?.getAttribute('tabindex'), '0')
  assert.equal(radios.indexOf(selected as Element), 10)
  await act(() => (selected as unknown as HTMLElement).focus())
  await press('ArrowUp')
  await press('ArrowUp')
  await press('ArrowRight')
  await press('End')
  await press('Home')
  assert.deepEqual(picked, [
    '34-assistant.png',
    '30-ops.png',
    '31-finance.png',
    '29-amelia-earhart.svg',
    '30-ops.png',
  ])

  await render('35-research.png')
  assert.equal(
    container.querySelector('[aria-checked="true"]')?.getAttribute('aria-label'),
    'Research',
  )
  await act(() => root.unmount())
})
