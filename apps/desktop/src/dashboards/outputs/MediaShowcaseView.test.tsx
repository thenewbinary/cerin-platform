import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { MediaCover } from './MediaCover'
import { MediaShowcaseView } from './MediaShowcaseView'

import type { DashboardFeedItem } from '../schema'

// Run with: cd apps/desktop && bun test src/dashboards/outputs/MediaShowcaseView.test.tsx

const items: DashboardFeedItem[] = [
  {
    id: 'reel',
    title: 'Three ways we cut onboarding to a minute',
    channel: 'instagram',
    format: 'reel',
    durationSec: 34,
    outlierMultiplier: 4.2,
    metrics: { views: 218000, saves: 3100 },
    url: 'https://www.instagram.com/p/7',
  },
  {
    id: 'carousel',
    title: 'Seven launch lessons',
    channel: 'linkedin',
    format: 'carousel',
    slideCount: 7,
    metrics: { impressions: 54000 },
  },
]

test('each winner sits on a matte with its outlier score, length and numbers', () => {
  const markup = renderToStaticMarkup(
    createElement(MediaShowcaseView, { items, onAction: () => undefined }),
  )

  assert.match(markup, /4.2x avg/)
  assert.match(markup, /title="4.2x this channel&#x27;s average for the same format"/)
  assert.match(markup, /0:34/)
  assert.match(markup, /7 slides/)
  assert.match(markup, /aspect-\[9\/16\]/)
  assert.match(markup, /w-\[180px\]/)
  assert.match(markup, /aspect-\[4\/5\]/)
  assert.match(markup, /w-\[256px\]/)
  assert.match(markup, /218K/)
  assert.match(markup, /href="https:\/\/www.instagram.com\/p\/7"/)
  assert.equal((markup.match(/Remix hook/g) ?? []).length, 2)
})

test('without a way to reach the Bot there is nothing to press', () => {
  const markup = renderToStaticMarkup(createElement(MediaShowcaseView, { items }))

  assert.doesNotMatch(markup, /<button/)
})

test('Remix hook asks the Bot about that post, once', async () => {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const prompts: string[] = []

  await act(async () => {
    root.render(createElement(MediaShowcaseView, { items, onAction: (p) => prompts.push(p) }))
  })
  const remix = [...container.querySelectorAll('button')][0] as unknown as HTMLButtonElement

  await act(async () => remix.click())
  await act(async () => remix.click())
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /Three ways we cut onboarding to a minute/)
  assert.match(prompts[0], /4.2x the channel average/)
  assert.match(container.textContent ?? '', /Sent to Bot/)
  await act(async () => root.unmount())
})

test('a new image URL gets its own try after the old one failed', async () => {
  const { createRoot } = await import('react-dom/client')
  const container = document.createElement('div')
  const root = createRoot(container)
  const show = (mediaUrl: string) =>
    act(async () =>
      root.render(createElement(MediaCover, { item: { ...items[0], mediaUrl }, className: '' })),
    )

  await show('https://cdn.test/broken.jpg')
  await act(async () => container.querySelector('img')?.dispatchEvent(new window.Event('error')))
  assert.equal(container.querySelector('img'), null)
  await show('https://cdn.test/fresh.jpg')
  assert.equal(container.querySelector('img')?.getAttribute('src'), 'https://cdn.test/fresh.jpg')
  await act(async () => root.unmount())
})
