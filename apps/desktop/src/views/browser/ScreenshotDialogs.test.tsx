import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { StrictMode, act, createElement } from 'react'

import type { ReactNode } from 'react'

mock.module('../../components/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) =>
    createElement('div', { role: 'dialog' }, children),
}))
mock.module('./ShareButtons', () => ({ ShareButtons: () => null }))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const live = new Set<string>()
let made = 0

URL.createObjectURL = () => {
  made += 1
  const url = `blob:test/${String(made)}`

  live.add(url)

  return url
}
URL.revokeObjectURL = (url: string) => {
  live.delete(url)
}

const { createRoot } = await import('react-dom/client')
const { ScreenshotPreview } = await import('./ScreenshotDialogs')

test('the preview shows a URL that is still alive after StrictMode remounts it, and frees it on close', async () => {
  const container = document.createElement('div')
  const root = createRoot(container)
  const shot = { png: new Blob(['png'], { type: 'image/png' }), pageUrl: 'http://127.0.0.1/' }
  const none = () => {}

  await act(async () => {
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(ScreenshotPreview, {
          shot,
          onClose: none,
          onDraw: none,
          onGrabAnother: none,
        }),
      ),
    )
  })
  const src = container.querySelector('img')?.getAttribute('src')

  assert.ok(
    src && live.has(src),
    `the image's ${String(src)} to be a live object URL, live: ${[...live].join(', ')}`,
  )
  await act(async () => root.unmount())
  assert.equal(live.size, 0)
})
