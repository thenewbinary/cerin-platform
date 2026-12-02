import { describe, expect, test } from 'bun:test'

import {
  panelOutputSchema,
  panelProvenanceSchema,
  outputMatchesKind,
} from '@/lib/dashboards/panel-output'

describe('panelOutputSchema', () => {
  test('accepts a valid chart payload (ChartPayload-shaped)', () => {
    const r = panelOutputSchema.safeParse({
      kind: 'chart',
      type: 'area',
      title: 'Spend',
      xKey: 'date',
      series: [{ key: 'usd', label: 'USD' }],
      data: [
        { date: '2026-07-01', usd: 12 },
        { date: '2026-07-02', usd: null },
      ],
    })

    expect(r.success).toBe(true)
  })

  test('rejects a chart row whose series cell is not number|null', () => {
    const r = panelOutputSchema.safeParse({
      kind: 'chart',
      type: 'line',
      title: 'Spend',
      xKey: 'date',
      series: [{ key: 'usd' }],
      data: [{ date: '2026-07-01', usd: 'oops' }],
    })

    expect(r.success).toBe(false)
  })

  test('rejects a chart row missing the xKey', () => {
    const r = panelOutputSchema.safeParse({
      kind: 'chart',
      type: 'bar',
      title: 'Spend',
      xKey: 'date',
      series: [{ key: 'usd' }],
      data: [{ usd: 5 }],
    })

    expect(r.success).toBe(false)
  })

  test('accepts scalar and defaults unit to usd', () => {
    const r = panelOutputSchema.safeParse({ kind: 'scalar', title: 'Total', value: 17442 })

    expect(r.success).toBe(true)
    if (r.success && r.data.kind === 'scalar') expect(r.data.unit).toBe('usd')
  })

  test('accepts a table payload', () => {
    const r = panelOutputSchema.safeParse({
      kind: 'table',
      title: 'By service',
      columns: [{ key: 'name' }, { key: 'usd', numeric: true }],
      rows: [{ name: 'cpx32', usd: 970 }],
    })

    expect(r.success).toBe(true)
  })

  test('outputMatchesKind guards panel/output agreement', () => {
    const chart = panelOutputSchema.parse({
      kind: 'chart',
      type: 'area',
      title: 't',
      xKey: 'x',
      series: [{ key: 'y' }],
      data: [{ x: '1', y: 1 }],
    })

    expect(outputMatchesKind(chart, 'chart')).toBe(true)
    expect(outputMatchesKind(chart, 'scalar')).toBe(false)
  })

  test('accepts agent-reported status_list, feed (calendar/cards/list), and brief outputs + provenance', () => {
    const statusList = panelOutputSchema.safeParse({
      kind: 'status_list',
      title: 'Connected Social Sources',
      items: [
        { id: 'x', label: '@cerin_ai', sublabel: 'X / Twitter', status: 'ok', value: '12.4k' },
        { id: 'ig', label: '@cerin.ai', status: 'warn', value: 'Reauth needed' },
      ],
    })

    expect(statusList.success).toBe(true)

    const feed = panelOutputSchema.safeParse({
      kind: 'feed',
      title: 'Upcoming Posts',
      view: 'calendar',
      items: [
        {
          id: 'post-1',
          title: 'Why AI social tools produce slop (and our 5-stage loop)',
          channel: 'x',
          status: 'pending_approval',
          scheduledAt: '2026-12-03T15:00:00Z',
          metrics: { predictedHookScore: 92 },
          tags: ['founder', 'thread'],
        },
      ],
    })

    expect(feed.success).toBe(true)
    if (feed.success) expect(outputMatchesKind(feed.data, 'feed')).toBe(true)

    const mediaShowcase = panelOutputSchema.safeParse({
      kind: 'feed',
      title: 'Best Performing Videos & Top Posts',
      view: 'media',
      items: [
        {
          id: 'vid-1',
          title: 'How our Marketing Bot runs a real social loop while my laptop is closed',
          channel: 'tiktok',
          format: 'tiktok',
          aspectRatio: '9:16',
          durationSec: 34,
          outlierMultiplier: 4.2,
          mediaUrl: 'https://cdn.cerin.ai/covers/vid-1.jpg',
          metrics: { views: '218K', saveRate: '6.4%' },
          unread: false,
        },
      ],
    })

    expect(mediaShowcase.success).toBe(true)

    const brief = panelOutputSchema.safeParse({
      kind: 'brief',
      title: 'Weekly Strategy Brief',
      headline: 'Carousels beat AI avatar reels 4.2x on saves',
      bodyMarkdown: '- Double down on breakdown carousels\n- Cut generic product B-roll',
      highlights: [{ label: 'Avg Saves', value: '+310%', tone: 'positive' }],
      sources: [
        { label: 'X', count: 42 },
        { label: 'Instagram', count: 19 },
      ],
    })

    expect(brief.success).toBe(true)
    expect(
      panelProvenanceSchema.safeParse({
        reportedByBotId: 'marketing-bot',
        sourceUrls: ['https://x.com/cerin_ai'],
        note: 'Synced from live X & IG analytics',
      }).success,
    ).toBe(true)
  })
})
