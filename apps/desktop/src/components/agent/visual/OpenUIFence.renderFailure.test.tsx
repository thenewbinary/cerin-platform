import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

mock.module('../../ChartPlot', () => ({
  ChartPlot: () => {
    throw new Error('synthetic chart failure')
  },
}))

const dom = new Window({ url: 'https://app.test/' })

delete (dom.Element.prototype as { animate?: unknown }).animate
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  SVGElement: dom.SVGElement,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  matchMedia: dom.matchMedia.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { MessageResponse } = await import('../MessageResponse')

// Synthetic content only.
const text = [
  'Before the visual.',
  '```openui-lang',
  'root = Visual("Synthetic", "Fixture", [c])',
  'c = BarChart("Bars", ["a", "b"], [Series("s", [1, 2])])',
  '```',
  'After the visual.',
].join('\n')

test('a renderer that throws leaves the reply intact and shows the fallback', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(MessageResponse, { structuredVisuals: true, children: text }))
  })
  for (let i = 0; i < 20; i++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  assert.equal(
    container.querySelector('[data-openui-fallback]')?.getAttribute('data-openui-fallback'),
    'invalid',
  )
  assert.match(
    container.textContent,
    /This visual could not be shown\. The rest of the reply is unaffected\./,
  )
  assert.match(container.textContent, /Before the visual\./)
  assert.match(container.textContent, /After the visual\./)
  assert.equal(container.querySelector('[data-openui-visual]'), null, 'no partial card is left')
  act(() => {
    root.unmount()
  })
})
