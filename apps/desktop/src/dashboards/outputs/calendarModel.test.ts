import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  dayKey,
  formatDuration,
  groupByDay,
  initialAnchor,
  mediaAspect,
  monthWeeks,
  shiftAnchor,
  startOfWeek,
  weekDays,
} from './calendarModel.ts'

// Local times, so the tests hold in any time zone. Wednesday 2 December 2026.
const today = new Date(2026, 11, 2, 9, 30)
const at = (month: number, day: number, hour = 10) => new Date(2026, month, day, hour).toISOString()

test('a week runs Monday to Sunday around the day', () => {
  assert.equal(dayKey(startOfWeek(today)), '2026-11-30')
  assert.deepEqual(weekDays(today).map(dayKey), [
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
    '2026-12-06',
  ])
  // A Sunday belongs to the week that started six days before it.
  assert.equal(dayKey(startOfWeek(new Date(2026, 11, 6))), '2026-11-30')
})

test('a month is covered by whole weeks', () => {
  const weeks = monthWeeks(today)

  assert.equal(dayKey(weeks[0][0]), '2026-11-30')
  assert.equal(dayKey(weeks[weeks.length - 1][6]), '2027-01-03')
  assert.ok(weeks.every((week) => week.length === 7))
})

test('the calendar opens on this week when something is planned in it', () => {
  const anchor = initialAnchor([{ id: 'a', title: 'A', scheduledAt: at(11, 4) }], today)

  assert.equal(dayKey(anchor), '2026-12-02')
})

test('otherwise it opens on the next planned post, or the latest past one', () => {
  const later = [
    { id: 'a', title: 'A', scheduledAt: at(11, 20) },
    { id: 'b', title: 'B', scheduledAt: at(11, 15) },
    { id: 'c', title: 'C' },
  ]

  assert.equal(dayKey(initialAnchor(later, today)), '2026-12-15')
  assert.equal(
    dayKey(initialAnchor([{ id: 'p', title: 'P', publishedAt: at(9, 1) }], today)),
    '2026-10-01',
  )
  assert.equal(dayKey(initialAnchor([], today)), '2026-12-02')
})

test('stepping moves a week, or to the 1st of the next month', () => {
  assert.equal(dayKey(shiftAnchor('week', today, 1)), '2026-12-09')
  assert.equal(dayKey(shiftAnchor('week', today, -1)), '2026-11-25')
  assert.equal(dayKey(shiftAnchor('month', today, 1)), '2027-01-01')
})

test('posts group by local day in time order, and undated ones stay apart', () => {
  const { byDay, undated } = groupByDay([
    { id: 'late', title: 'Late', scheduledAt: at(11, 3, 18) },
    { id: 'none', title: 'None' },
    { id: 'early', title: 'Early', scheduledAt: at(11, 3, 8) },
    { id: 'bad', title: 'Bad', scheduledAt: 'not a date' },
  ])

  assert.deepEqual(
    byDay.get('2026-12-03')?.map((i) => i.id),
    ['early', 'late'],
  )
  assert.deepEqual(
    undated.map((i) => i.id),
    ['none', 'bad'],
  )
})

test('durations read as minutes and seconds', () => {
  assert.equal(formatDuration(34), '0:34')
  assert.equal(formatDuration(725), '12:05')
  assert.equal(formatDuration(undefined), null)
  assert.equal(formatDuration(-1), null)
})

test('covers are portrait for video, 4:5 for carousels, and absent for a bare text post', () => {
  assert.equal(mediaAspect({ id: 'r', title: 'R', format: 'reel' }), '9:16')
  assert.equal(mediaAspect({ id: 'v', title: 'V', durationSec: 12 }), '9:16')
  assert.equal(mediaAspect({ id: 'c', title: 'C', format: 'carousel' }), '4:5')
  assert.equal(mediaAspect({ id: 'i', title: 'I', mediaUrl: 'https://cdn.test/a.jpg' }), '16:9')
  assert.equal(mediaAspect({ id: 's', title: 'S', format: 'reel', aspectRatio: '1:1' }), '1:1')
  assert.equal(mediaAspect({ id: 't', title: 'T', format: 'thread' }), null)
})
