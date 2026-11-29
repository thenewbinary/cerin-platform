import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeActivityRead } from './businessHomeActivity.tsx'
import type { ReactElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
// ui-sdk builds its own events, so they must come from the same DOM as the elements.
for (const key of Object.getOwnPropertyNames(dom))
  if (/^(\w*Event|EventTarget)$/.test(key)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
// What ui-sdk's testing guide stubs where a DOM has no layout.
const proto = dom.HTMLElement.prototype as unknown as Record<string, unknown>

proto.showPopover = () => {}
proto.hidePopover = () => {}
proto.getAnimations = () => []
proto.scrollIntoView = () => {}
proto.checkVisibility = () => true
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

// The agent bridge is created in this test only; Home never creates one.
const { createAgent } = await import('@ui-sdk/react/agent')
const agent = createAgent()
const { HomeActivity } = await import('./businessHomeActivity.tsx')
const { HomeSegmented } = await import('./businessHomeSegmented.tsx')
const { HomeChart } = await import('./businessHomeChart.tsx')
const { homeZoneDate } = await import('./businessHomeModel.ts')
const { createRoot } = await import('react-dom/client')

type Root = ReturnType<typeof createRoot>

async function render(
  element: ReactElement,
  check: (container: HTMLElement, root: Root) => Promise<void>,
) {
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const root = createRoot(container)

  try {
    await act(() => root.render(element))
    await check(container, root)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
}

const key = (target: Element, name: string) =>
  act(() => {
    target.dispatchEvent(new dom.KeyboardEvent('keydown', { key: name, bubbles: true }) as never)
  })

// 9:10 in New York, whatever zone the machine running the test is in.
const NOW = Date.UTC(2026, 10, 29, 14, 10)
const day = (offset: number, zone = 'America/New_York') =>
  homeZoneDate(NOW - offset * 24 * 60 * 60_000, zone)!
const days = (counts: number[]) =>
  counts.map((active, i) => ({ date: day(counts.length - 1 - i), active }))
const read = (counts: number[], extra: Partial<HomeActivityRead> = {}): HomeActivityRead => ({
  data: {
    range: '7d',
    timeZone: 'America/New_York',
    checkedAt: new Date(NOW).toISOString(),
    capped: false,
    days: days(counts),
  },
  isError: false,
  isPending: false,
  dataUpdatedAt: NOW,
  ...extra,
})
const props = (activity: HomeActivityRead) => ({
  activity,
  period: '7d' as const,
  now: NOW,
  onDetail: (date?: string) => detail.push(date),
  onSources: () => sources++,
})
let detail: (string | undefined)[] = []
let sources = 0

test('activity leads with observed days, and the table shows the very values the chart plots', async () => {
  detail = []
  const counts = [0, 2, 0, 5, 1, 0, 3]

  await render(createElement(HomeActivity, props(read(counts))), async (container) => {
    const stats = container.querySelector('.business-home-stats')?.textContent ?? ''

    assert.match(stats, /Latest day3Today/)
    assert.match(stats, /Busiest day5/)
    assert.match(stats, /Days with activity4 of 7/)
    assert.doesNotMatch(container.textContent, /11\b.*total/i, 'no period total')
    assert.match(container.textContent, /America\/New_York/)
    const charted = [...container.querySelectorAll('.business-home-chart-point')].map(
      (point) => /Active conversations: (\d+)/.exec(point.getAttribute('aria-label') ?? '')?.[1],
    )

    assert.deepEqual(charted, counts.map(String))
    // The x axis names the latest day Today.
    assert.match(container.querySelector('[data-latest]')?.textContent ?? '', /Today/)

    const table = [...container.querySelectorAll('[role="radio"]')].find(
      (item) => item.textContent === 'Table',
    ) as HTMLElement

    await act(() => table.click())
    const rows = [...container.querySelectorAll('.business-home-table tbody td')].map(
      (cell) => cell.textContent,
    )

    assert.deepEqual(rows, [...counts].reverse().map(String))
    assert.equal(container.querySelector('.business-home-chart'), null)
    assert.deepEqual(detail, [], 'switching views opens nothing')
  })
})

test("Today is the read time zone's date, not the device's", async () => {
  // UTC+14 and UTC-11 are 25 hours apart, so at any instant their dates differ.
  const east = 'Pacific/Kiritimati'
  const west = 'Pacific/Pago_Pago'
  const counts = [1, 2, 3]
  const zoned = (zone: string, dates: string[]) => ({
    ...read(counts),
    data: {
      ...read(counts).data!,
      timeZone: zone,
      days: counts.map((active, i) => ({ date: dates[i], active })),
    },
  })
  const eastDays = [day(2, east), day(1, east), day(0, east)]

  await render(createElement(HomeActivity, props(zoned(east, eastDays))), async (container) => {
    assert.match(
      container.querySelector('.business-home-stats')?.textContent ?? '',
      /Latest day3Today/,
    )
    assert.match(container.querySelector('[data-latest]')?.textContent ?? '', /Today/)
  })
  // The same days read in a zone where the latest date is not today yet: the latest is a date,
  // and Today marks only the bucket that is today there.
  await render(createElement(HomeActivity, props(zoned(west, eastDays))), async (container) => {
    const stats = container.querySelector('.business-home-stats')?.textContent ?? ''

    assert.doesNotMatch(stats, /Today/)
    assert.doesNotMatch(container.querySelector('[data-latest]')?.textContent ?? '', /Today/)
    const todays = [...container.querySelectorAll('.business-home-axis')].filter(
      (label) => label.textContent === 'Today',
    )

    assert.ok(todays.length <= 1)
    assert.equal(eastDays.includes(day(0, west)), todays.length === 1)
  })
  // A zone that cannot be resolved never guesses: dates only.
  await render(
    createElement(HomeActivity, props(zoned('Not/A_Zone', eastDays))),
    async (container) => {
      assert.doesNotMatch(container.textContent, /Today/)
      assert.match(
        container.querySelector('.business-home-stats')?.textContent ?? '',
        /Latest day3/,
      )
    },
  )
})

test('the daily series is a line over a gradient area with every source point, and zero days sit on zero', async () => {
  const counts = [1, 2, 0, 0, 7, 5, 4]

  await render(createElement(HomeActivity, props(read(counts))), async (container) => {
    assert.ok(container.querySelector('.business-home-line'), 'a trend line')
    assert.ok(container.querySelector('.business-home-area'), 'a gradient area under it')
    // Straight segments between source points only: no curve commands that would invent values between days.
    assert.doesNotMatch(
      container.querySelector('.business-home-line')?.getAttribute('d') ?? '',
      /[CQSTA]/i,
    )
    const dots = [...container.querySelectorAll('.business-home-dot')]

    assert.equal(dots.length, counts.length, 'one mark per day')
    const zero = Number(container.querySelector('.business-home-grid-zero')?.getAttribute('y1'))

    counts.forEach((count, i) => {
      const cy = Number(dots[i].getAttribute('cy'))

      if (count === 0) assert.ok(Math.abs(cy - zero) < 0.01, `day ${String(i)} is on zero`)
      else assert.ok(cy < zero, `day ${String(i)} is above zero`)
    })
    // The summary follows the plot it describes.
    const chart = container.querySelector('.business-home-chart')!
    const stats = container.querySelector('.business-home-stats')!

    assert.ok(chart.compareDocumentPosition(stats as never) & 4, 'the facts come after the chart')
  })
})

test('a successful all-zero read explains the dated range instead of drawing a blank plot', async () => {
  sources = 0
  await render(
    createElement(HomeActivity, props(read([0, 0, 0, 0, 0, 0, 0]))),
    async (container) => {
      assert.equal(container.querySelector('.business-home-chart'), null)
      const zero = container.querySelector('.business-home-zero')?.textContent ?? ''

      assert.match(zero, /No recorded activity from .+ to .+\. The table still lists every day\./)
      assert.match(container.querySelector('.business-home-stats')?.textContent ?? '', /0 of 7/)
      const buttons = [...container.querySelectorAll('.business-home-zero button')] as HTMLElement[]

      await act(() => buttons[1].click())
      assert.equal(sources, 1)
      await act(() => buttons[0].click())
      const zeros = [...container.querySelectorAll('.business-home-table tbody td')].map(
        (cell) => cell.textContent,
      )

      assert.deepEqual(zeros, ['0', '0', '0', '0', '0', '0', '0'])
    },
  )
})

test('loading, failed and refreshing reads never look like zero activity', async () => {
  await render(
    createElement(HomeActivity, props({ isError: false, isPending: true, dataUpdatedAt: 0 })),
    async (container) => {
      assert.match(container.textContent, /Loading…/)
      assert.equal(container.querySelector('.business-home-stats'), null)
      assert.ok(container.querySelector('[aria-busy="true"]'))
    },
  )
  await render(
    createElement(HomeActivity, props(read([1, 2, 3], { isError: true }))),
    async (container) => {
      assert.match(container.textContent, /Execution history could not refresh\./)
      assert.match(container.textContent, /Refresh failed · Last success/)
      assert.equal(container.querySelector('.business-home-stats'), null, 'old data is not current')
      assert.equal(container.querySelector('.business-home-chart'), null)
    },
  )
  await render(
    createElement(HomeActivity, props(read([1, 2, 3], { isFetching: true }))),
    async (container) => {
      assert.match(container.textContent, /Refreshing…/)
      assert.ok(container.querySelector('.business-home-chart'))
    },
  )
  await render(
    createElement(
      HomeActivity,
      props({ ...read([1]), data: { ...read([1]).data!, capped: true } }),
    ),
    async (container) => {
      assert.match(container.textContent, /Partial execution history/)
    },
  )
})

test('a late 30-day answer is never shown under the 7-day selection', async () => {
  const late = read(Array.from({ length: 30 }, () => 4))

  await render(
    createElement(HomeActivity, {
      ...props({ ...late, data: { ...late.data!, range: '30d' } }),
      period: '7d',
    }),
    async (container) => {
      assert.equal(container.querySelector('.business-home-stats'), null)
      assert.equal(container.querySelector('.business-home-chart'), null)
      assert.match(container.textContent, /Loading…/)
      assert.match(container.textContent, /Last 7 days/)
    },
  )
})

test('an inspected day survives a poll and a range change, and Enter opens that same day', async () => {
  detail = []
  const thirty = read(Array.from({ length: 30 }, (_, i) => i % 4))

  await render(createElement(HomeActivity, props(thirty)), async (container, root) => {
    const pick = () =>
      [...container.querySelectorAll('.business-home-chart-point')].find(
        (point) => point.getAttribute('tabindex') === '0',
      ) as HTMLElement
    const series = () => container.querySelector('.business-home-series')
    const target = day(3)
    const points = [...container.querySelectorAll('.business-home-chart-point')] as HTMLElement[]

    await act(() => points[26].focus())
    assert.match(pick().getAttribute('aria-label') ?? '', /Active conversations: 2/)
    const drawn = series()

    // A poll with the same days: no redraw, same focused day.
    await act(() =>
      root.render(createElement(HomeActivity, props(read(thirty.data!.days.map((d) => d.active))))),
    )
    assert.equal(series(), drawn, 'a poll does not replay the draw-in')
    assert.equal(dom.document.activeElement, pick())

    // The 7-day range still holds that day: it stays chosen, and the chart draws in once for the new range.
    const seven = {
      ...thirty,
      data: { ...thirty.data!, range: '7d' as const, days: thirty.data!.days.slice(-7) },
    }

    await act(() => root.render(createElement(HomeActivity, props(seven))))
    assert.notEqual(series(), drawn)
    await key(pick(), 'Enter')
    assert.deepEqual(detail, [target])
  })
})

test('the period and view controls run their callback once from a pointer and once from the keyboard', async () => {
  const changes: string[] = []

  await render(
    createElement(HomeSegmented<'7d' | '30d'>, {
      label: 'Reporting period',
      value: '30d',
      options: [
        { value: '7d', label: '7 days' },
        { value: '30d', label: '30 days' },
      ],
      onChange: (value) => changes.push(value),
    }),
    async (container) => {
      const items = [...container.querySelectorAll('[role="radio"]')] as HTMLElement[]

      assert.equal(items.length, 2)
      assert.equal(items[1].getAttribute('aria-checked'), 'true')
      assert.equal(
        container.querySelector('[role="radiogroup"]')?.getAttribute('aria-label'),
        'Reporting period',
      )
      await act(() => items[0].click())
      assert.deepEqual(changes, ['7d'])
      // Pressing the already-chosen item changes nothing.
      await act(() => items[1].click())
      assert.deepEqual(changes, ['7d'])
      await act(() => items[1].focus())
      await key(items[1], 'ArrowLeft')
      assert.deepEqual(changes, ['7d', '7d'])
    },
  )
})

test('an agent can find the period and view controls by name and switch the view locally', async () => {
  detail = []
  await render(
    createElement('div', null, [
      createElement(HomeSegmented<'7d' | '30d'>, {
        key: 'period',
        label: 'Reporting period',
        value: '30d',
        options: [
          { value: '7d', label: '7 days' },
          { value: '30d', label: '30 days' },
        ],
        onChange: () => {},
      }),
      createElement(HomeActivity, { key: 'activity', ...props(read([1, 2, 3])) }),
    ]),
    async (container) => {
      const entries = agent
        .snapshot()
        .filter((entry) => !entry.offPage && entry.component !== 'more')

      for (const entry of entries)
        assert.ok(entry.label, `${entry.component} ${entry.ref} has no name`)
      const labels = entries.map((entry) => entry.label)

      assert.ok(labels.includes('Reporting period'))
      assert.ok(labels.includes('Activity view'))
      const result = await act(() =>
        agent.act({ steps: [{ ref: 'Activity view', action: 'setValue', args: ['table'] }] }),
      )

      assert.equal(result.ok, true, result.error?.message)
      assert.ok(container.querySelector('.business-home-table'))
      assert.deepEqual(detail, [], 'a local view change sends nothing')
    },
  )
})

test('chart readouts flip beside the point so the first and last days stay inside the plot', async () => {
  await render(
    createElement(HomeChart, {
      label: 'Activity',
      type: 'line',
      xKey: 'date',
      series: [{ key: 'active', label: 'A very long series label that wraps' }],
      data: days([1, 4, 2, 6, 3]),
    }),
    async (container) => {
      const points = [...container.querySelectorAll('.business-home-chart-point')] as HTMLElement[]

      await act(() => points[0].focus())
      const first = container.querySelector('[role="tooltip"]') as HTMLElement

      assert.equal(first.dataset.side, 'right')
      assert.ok(first.style.left && !first.style.right)
      await key(points[0], 'End')
      const last = container.querySelector('[role="tooltip"]') as HTMLElement

      assert.equal(last.dataset.side, 'left')
      assert.ok(last.style.right && !last.style.left)
      assert.match(last.textContent, /A very long series label that wraps3/)
    },
  )
})

test('a chart whose values are all zero says so instead of drawing an empty plot', async () => {
  await render(
    createElement(HomeChart, {
      label: 'Signups',
      type: 'bar',
      xKey: 'date',
      series: [{ key: 'active' }],
      data: days([0, 0, 0]),
    }),
    async (container) => {
      assert.match(
        container.querySelector('.business-home-plot-note')?.textContent ?? '',
        /Every value here is 0\./,
      )
      // The values stay inspectable.
      assert.equal(container.querySelectorAll('.business-home-chart-point').length, 3)
    },
  )
})

test('reduced motion removes every Home animation and transition, and none of them loops', () => {
  const css = readFileSync(new URL('./businessHome.css', import.meta.url), 'utf8')
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))

  assert.ok(reduced.includes('.business-home *,'), 'reduced motion covers all of Home')
  assert.ok(reduced.includes('animation: none !important;'))
  assert.ok(reduced.includes('transition: none !important;'))
  assert.ok(!css.includes('infinite'), 'no continuous animation')
  const durations = css
    .split(';')
    .filter((rule) => /\b(animation|transition)(-duration)?:/.test(rule))
    .flatMap((rule) =>
      rule.split(/\s+/).filter((word) => word.endsWith('ms') || word.endsWith('s')),
    )
    .map((word) =>
      word.endsWith('ms') ? Number(word.slice(0, -2)) : Number(word.slice(0, -1)) * 1000,
    )
    .filter((ms) => Number.isFinite(ms))

  assert.ok(durations.length > 0)
  for (const ms of durations)
    // The chart's draw-in is the longest motion; nothing on Home runs for a second or more.
    assert.ok(ms < 1000, `${String(ms)}ms is longer than a bounded transition`)
})
