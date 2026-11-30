import assert from 'node:assert/strict'

import { observability } from '@openuidev/observability'
import { afterAll, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactElement } from 'react'

// One DOM for the file; bun runs each component test file in its own process.
const dom = new Window({ url: 'https://app.test/' })
const globals: Record<string, unknown> = {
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
}

// happy-dom's Web Animations reject on cancel; framer-motion falls back to its own frame loop without them.
delete (dom.Element.prototype as { animate?: unknown }).animate

const saved = Object.keys(globals).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)

for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
afterAll(() => {
  for (const [key, descriptor] of saved)
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete (globalThis as Record<string, unknown>)[key]
})

const { createRoot } = await import('react-dom/client')
const { MessageResponse } = await import('../MessageResponse')
const { StatView } = await import('./VisualCard')
const { ChartTooltipContent } = await import('../../ChartPlot')

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

// Synthetic content only: no production messages or data.
const PROGRAM = [
  'root = Visual("Weekly runs", "Synthetic fixture", [stats, trend, table], "Fixture time")',
  'stats = StatRow([Stat("Runs", 12), Stat("Unknown", null)])',
  'trend = LineChart("Runs per day", ["D1", "D2", "D3"], [Series("Runs", [3, null, 5])], "runs")',
  'table = Table("Rows", ["Name", "Value"], [["Row A", 1], ["Row B", null]])',
].join('\n')
const fenced = (body: string, close = true) => `\`\`\`openui-lang\n${body}${close ? '\n```' : ''}`
const reply = (body = PROGRAM, close = true) =>
  `Before the visual.\n\n${fenced(body, close)}${close ? '\n\nAfter the visual.' : ''}`

/** Lets lazy imports and effects finish. */
async function settle() {
  for (let i = 0; i < 20; i++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
}

async function mount(element: ReactElement) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(element)
  })
  await settle()

  return {
    container,
    rerender: async (next: ReactElement) => {
      await act(async () => {
        root.render(next)
      })
      await settle()
    },
    unmount: () => {
      act(() => {
        root.unmount()
      })
      container.remove()
    },
  }
}

const response = (text: string, extra: Record<string, unknown> = {}) =>
  createElement(MessageResponse, { structuredVisuals: true, children: text, ...extra })

test('a bot reply shows its visual once, with the prose before and after it', async () => {
  const view = await mount(response(reply(), { visualAuthor: 'Ops' }))
  const cards = view.container.querySelectorAll('[data-openui-visual]')
  const text = view.container.textContent

  assert.equal(cards.length, 1)
  assert.equal(cards[0].getAttribute('aria-label'), 'Visual from Ops')
  assert.match(text, /Before the visual\./)
  assert.match(text, /After the visual\./)
  assert.match(text, /Weekly runs/)
  assert.match(text, /Source: Synthetic fixture · As of Fixture time/)
  assert.match(text, /No data/, 'an unknown value says so')
  assert.doesNotMatch(text, /root = Visual/, 'the program is not also shown as code')
  view.unmount()
})

test('a surface that did not opt in keeps the block as ordinary code', async () => {
  const view = await mount(createElement(MessageResponse, { children: reply() }))

  assert.equal(view.container.querySelector('[data-openui-visual]'), null)
  assert.equal(view.container.querySelector('[data-openui-pending]'), null)
  assert.match(view.container.textContent, /root = Visual\("Weekly runs"/)
  view.unmount()
})

test('other code fences, a second visual block and examples stay literal code', async () => {
  const second = PROGRAM.replace('Weekly runs', 'Second block')
  const text = [
    '```js\nroot = Visual("In JS", "x", [])\n```',
    fenced(PROGRAM),
    'Between.',
    fenced(second),
    '````markdown\n```openui-lang\nroot = Visual("Example", "x", [])\n```\n````',
  ].join('\n\n')
  const view = await mount(response(text))
  const content = view.container.textContent

  assert.equal(view.container.querySelectorAll('[data-openui-visual]').length, 1)
  assert.match(content, /root = Visual\("In JS"/)
  assert.match(content, /root = Visual\("Second block"/)
  assert.match(content, /root = Visual\("Example"/)
  assert.match(content, /Between\./)
  view.unmount()
})

test('a growing visual is pending, then renders once its fence closes', async () => {
  const view = await mount(response(reply(PROGRAM.slice(0, 80), false), { streaming: true }))

  assert.ok(view.container.querySelector('[data-openui-pending]'))
  assert.match(view.container.textContent, /Preparing visual…/)
  assert.equal(view.container.querySelector('[data-openui-visual]'), null, 'nothing partial')

  await view.rerender(response(reply(), { streaming: true }))
  assert.equal(view.container.querySelectorAll('[data-openui-visual]').length, 1)
  await view.rerender(response(reply(), { streaming: false }))
  assert.equal(view.container.querySelectorAll('[data-openui-visual]').length, 1)
  assert.equal(view.container.querySelector('[data-openui-pending]'), null)
  view.unmount()
})

test('a reply that stops mid-visual falls back with bounded source; nothing stale stays', async () => {
  const view = await mount(response(reply(PROGRAM.slice(0, 120), false), { streaming: true }))

  await view.rerender(response(reply(PROGRAM.slice(0, 120), false), { streaming: false }))
  const fallback = view.container.querySelector('[data-openui-fallback]')

  assert.equal(fallback?.getAttribute('data-openui-fallback'), 'incomplete')
  assert.match(view.container.textContent, /This visual stopped before it finished\./)
  assert.match(
    view.container.textContent,
    /Ask the bot to send it again, or to send it as a table\./,
  )
  assert.match(view.container.textContent, /Before the visual\./)
  assert.equal(fallback?.querySelector('summary')?.textContent, 'Code')
  assert.equal(view.container.querySelector('[data-openui-visual]'), null)
  assert.equal(view.container.querySelector('[data-openui-pending]'), null)
  view.unmount()
})

test('each refused visual names why, keeps the reply, and offers no action', async () => {
  const cases: [string, string, RegExp][] = [
    [
      PROGRAM.replace('[stats, trend, table]', '[q]') + '\nq = Query("list_users", {}, [])',
      'unsupported',
      /This visual uses a format Cerin cannot show\./,
    ],
    [
      PROGRAM.replace(
        '[["Row A", 1], ["Row B", null]]',
        `[${Array(51).fill('["r", 1]').join(', ')}]`,
      ),
      'tooLarge',
      /This visual is too large to show\./,
    ],
    [
      PROGRAM.replace('[stats, trend, table]', '[missing]'),
      'invalid',
      /This visual could not be shown\. The rest of the reply is unaffected\./,
    ],
  ]

  for (const [body, reason, message] of cases) {
    const view = await mount(response(reply(body)))
    const fallback = view.container.querySelector('[data-openui-fallback]')

    assert.equal(fallback?.getAttribute('data-openui-fallback'), reason)
    assert.match(view.container.textContent, message)
    assert.match(view.container.textContent, /After the visual\./)
    assert.equal(fallback?.querySelector('button, a, form, input'), null)
    view.unmount()
  }
})

test('hostile strings render as text, never as markup', async () => {
  const body = PROGRAM.replace('"Weekly runs"', '"<img src=x onerror=alert(1)>"').replace(
    '"Row A"',
    '"<script>alert(1)</script>"',
  )
  const view = await mount(response(reply(body)))
  const card = view.container.querySelector('[data-openui-visual]')

  assert.ok(card)
  assert.equal(card.querySelector('img, script, iframe, a[href]'), null)
  assert.match(card.textContent, /<img src=x onerror=alert\(1\)>/)
  view.unmount()
})

test('rendering and using a visual makes no request and publishes nothing', async () => {
  const calls: string[] = []
  const original = {
    fetch: globalThis.fetch,
    XMLHttpRequest: (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest,
    WebSocket: globalThis.WebSocket,
    sendBeacon: dom.navigator.sendBeacon,
  }
  const events: unknown[] = []
  const stop = observability.listenAll((event) => events.push(event))

  globalThis.fetch = (() => {
    calls.push('fetch')

    return Promise.reject(new Error('no network'))
  }) as unknown as typeof fetch
  Object.assign(globalThis, {
    XMLHttpRequest: class {
      open() {
        calls.push('xhr')
      }
    },
    WebSocket: function WebSocket() {
      calls.push('websocket')
    },
  })
  dom.navigator.sendBeacon = () => {
    calls.push('beacon')

    return false
  }
  try {
    const view = await mount(response(reply(PROGRAM.slice(0, 60), false), { streaming: true }))

    await view.rerender(response(reply(), { streaming: true }))
    await view.rerender(response(reply(), { streaming: false }))
    const tableToggle = [...view.container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Table',
    )

    assert.ok(tableToggle, 'the chart has a local Chart/Table switch')
    await act(async () => {
      tableToggle.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }))
    })
    await settle()
    assert.match(view.container.textContent, /D2/, 'the table shows the chart labels')
    view.unmount()
    await settle()
  } finally {
    stop()
    Object.assign(globalThis, original)
    dom.navigator.sendBeacon = original.sendBeacon
  }
  assert.deepEqual(calls, [])
  const leaked = events.filter((event) => JSON.stringify(event).includes('Weekly runs'))

  assert.deepEqual(leaked, [], 'no observability event carries the response')
})

test('a long table shows its first rows and expands locally', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => `["Row ${String(i + 1)}", ${String(i)}]`)
  const body = PROGRAM.replace('[["Row A", 1], ["Row B", null]]', `[${rows.join(', ')}]`)
  const view = await mount(response(reply(body)))

  assert.match(view.container.textContent, /Showing 10 of 12 rows\./)
  assert.doesNotMatch(view.container.textContent, /Row 12/)
  const showAll = [...view.container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Show all',
  )

  assert.ok(showAll)
  await act(async () => {
    showAll.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }))
  })
  assert.match(view.container.textContent, /Row 12/)
  assert.match(view.container.textContent, /Show fewer/)
  view.unmount()
})

test('a measurement keeps its unit in the title, the readout and the table, and a wide table scrolls by key', async () => {
  const body = [
    'root = Visual("Servers", "Synthetic fixture", [ram, inv])',
    'ram = BarChart("RAM capacity", ["a-01", "b-01"], [Series("RAM", [4, 32])], "GB")',
    'inv = Table("Returned inventory", ["Name", "Status", "RAM (GB)"], [["a-01", "running", 4], ["b-01", "running", 32]])',
  ].join('\n')
  const view = await mount(response(reply(body)))
  const caption = [...view.container.querySelectorAll('figcaption')].find((node) =>
    node.textContent.startsWith('RAM capacity'),
  )

  // The whole title and unit are the caption's own text; the view switch sits beside it, not inside it.
  assert.equal(caption?.textContent, 'RAM capacity · GB')
  assert.equal(caption.querySelector('[role="group"], button'), null)
  const table = [...view.container.querySelectorAll('button')].find(
    (b) => b.textContent === 'Table',
  )

  assert.ok(table)
  await act(async () => {
    table.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }))
  })
  assert.match(view.container.textContent, /4 GB/)
  assert.match(view.container.textContent, /32 GB/)
  // A table wider than the card is a named region a keyboard can focus and scroll.
  const region = [...view.container.querySelectorAll('[role="region"]')].find(
    (node) => node.getAttribute('aria-label') === 'Returned inventory',
  )

  assert.ok(region)
  assert.equal(region.getAttribute('tabindex'), '0')
  assert.deepEqual(
    [...region.querySelectorAll('th')].map((th) => th.textContent),
    ['Name', 'Status', 'RAM (GB)'],
  )
  view.unmount()

  // The point readout carries the unit with the value.
  const readout = await mount(
    createElement(ChartTooltipContent, {
      active: true,
      label: 'a-01',
      unit: 'GB',
      payload: [{ name: 'RAM', value: 4, color: '#000' }],
    }),
  )

  assert.match(readout.container.textContent, /a-01RAM4 GB/)
  readout.unmount()
  const unitless = await mount(
    createElement(ChartTooltipContent, {
      active: true,
      label: 'a-01',
      payload: [{ name: 'Runs', value: 4, color: '#000' }],
    }),
  )

  assert.match(unitless.container.textContent, /Runs4$/)
  unitless.unmount()
})

test('a history reply renders its visual still; it does not replay an entrance', async () => {
  const view = await mount(response(reply()))
  const card = view.container.querySelector('[data-openui-visual]')

  assert.ok(card)
  assert.doesNotMatch(card.getAttribute('style') ?? '', /opacity: 0/)
  view.unmount()
})

test('undeclared props never reach the DOM', async () => {
  const view = await mount(
    createElement(StatView, {
      props: {
        label: 'Latency',
        value: 12,
        className: 'evil-class',
        style: { position: 'fixed' },
        onClick: 'alert(1)',
        href: SCRIPT_URL,
        id: 'spoof',
      },
      renderNode: () => null,
    }),
  )
  const html = view.container.innerHTML

  assert.match(view.container.textContent, /Latency12/)
  for (const leaked of ['evil-class', 'fixed', 'onclick', SCRIPT_URL, 'spoof'])
    assert.ok(!html.includes(leaked), leaked)
  view.unmount()
})
