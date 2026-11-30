import { expect, test } from 'bun:test'

import { dailyHomeActivity } from './activity'

import type { RecentTurns } from '@/lib/agent/team-turns'

const at = (value: string) => Date.parse(value)
const read = {
  now: at('2026-11-28T16:00:00Z'),
  capped: false,
  sessions: [
    {
      session: { sessionId: 'a' },
      turns: [
        [at('2026-11-28T04:50:00Z'), at('2026-11-28T05:10:00Z')],
        [at('2026-11-28T06:00:00Z'), at('2026-11-28T06:30:00Z')],
      ],
    },
    {
      session: { sessionId: 'b' },
      turns: [[at('2026-11-28T14:00:00Z'), at('2026-11-28T15:00:00Z')]],
    },
  ],
} as RecentTurns

test('daily activity agrees across periods and deduplicates sessions crossing local midnight', () => {
  const week = dailyHomeActivity(read, '7d', 'America/New_York')
  const month = dailyHomeActivity(read, '30d', 'America/New_York')

  expect(week.days).toEqual(month.days.slice(-7))
  expect(week.days.slice(-2)).toEqual([
    { date: '2026-11-27', active: 1 },
    { date: '2026-11-28', active: 2 },
  ])
  expect(week.checkedAt).toBe(new Date(read.now).toISOString())
})
test('DST days and capped reads remain explicit', () => {
  const dst = {
    now: at('2026-11-02T17:00:00Z'),
    capped: true,
    sessions: [
      {
        session: { sessionId: 'a' },
        turns: [[at('2026-11-01T04:30:00Z'), at('2026-11-02T05:30:00Z')]],
      },
    ],
  } as RecentTurns
  const result = dailyHomeActivity(dst, '7d', 'America/New_York')

  expect(result.days.slice(-2)).toEqual([
    { date: '2026-11-01', active: 1 },
    { date: '2026-11-02', active: 1 },
  ])
  expect(result.capped).toBe(true)
})
