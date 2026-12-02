// Pure date math and media rules for the content calendar, kept apart from the
// views so they are testable without a DOM. Weeks start on Monday, in local time.

import { validDate } from './outputFormat.ts'

import type { DashboardFeedItem } from '../schema'

export type CalendarMode = 'week' | 'month' | 'list'

/** Local midnight of the day. */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/** The Monday on or before the day. */
export function startOfWeek(date: Date): Date {
  return addDays(date, -((date.getDay() + 6) % 7))
}

const pad = (n: number) => String(n).padStart(2, '0')

/** A stable local-day key, "YYYY-MM-DD". */
export function dayKey(date: Date): string {
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function sameDay(a: Date, b: Date): boolean {
  return dayKey(a) === dayKey(b)
}

/** When a post goes out, or went out. */
export function itemDate(item: DashboardFeedItem): Date | null {
  return validDate(item.scheduledAt ?? item.publishedAt)
}

export function weekDays(anchor: Date): Date[] {
  const monday = startOfWeek(anchor)

  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

/** The whole weeks, Monday to Sunday, that cover the anchor's month. */
export function monthWeeks(anchor: Date): Date[][] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)
  const weeks: Date[][] = []

  for (let monday = startOfWeek(first); monday <= last; monday = addDays(monday, 7))
    weeks.push(weekDays(monday))

  return weeks
}

/**
 * The day the calendar opens on: today when something is planned this week,
 * otherwise the next planned post (or the latest past one), so a report about
 * next month does not open on a blank week.
 */
export function initialAnchor(items: DashboardFeedItem[], today: Date): Date {
  const thisWeek = startOfWeek(today).getTime()
  const dates = items
    .map(itemDate)
    .filter((d): d is Date => d !== null)
    .sort((a, b) => a.getTime() - b.getTime())

  if (dates.length === 0) return startOfDay(today)
  if (dates.some((d) => startOfWeek(d).getTime() === thisWeek)) return startOfDay(today)

  return startOfDay(dates.find((d) => d.getTime() >= today.getTime()) ?? dates[dates.length - 1])
}

/** The anchor one week or month along; a month step lands on the 1st. */
export function shiftAnchor(mode: CalendarMode, anchor: Date, step: 1 | -1): Date {
  if (mode === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + step, 1)

  return addDays(anchor, 7 * step)
}

/** Dated posts by local day, each day in time order; undated posts on their own. */
export function groupByDay(items: DashboardFeedItem[]): {
  byDay: Map<string, DashboardFeedItem[]>
  undated: DashboardFeedItem[]
} {
  const byDay = new Map<string, DashboardFeedItem[]>()
  const undated: DashboardFeedItem[] = []

  for (const item of items) {
    const date = itemDate(item)

    if (!date) {
      undated.push(item)
      continue
    }
    const key = dayKey(date)

    byDay.set(key, [...(byDay.get(key) ?? []), item])
  }
  for (const day of byDay.values())
    day.sort((a, b) => (itemDate(a)?.getTime() ?? 0) - (itemDate(b)?.getTime() ?? 0))

  return { byDay, undated }
}

/** The calendar heading: "Nov 30 – Dec 6, 2026" for a week, "December 2026" for a month. */
export function rangeLabel(mode: CalendarMode, anchor: Date): string {
  if (mode === 'month')
    return anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const days = weekDays(anchor)
  const format = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })

  return format.formatRange(days[0], days[6])
}

/** A video's running time, "0:34" or "12:05". */
export function formatDuration(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null
  const whole = Math.round(seconds)

  return `${String(Math.floor(whole / 60))}:${pad(whole % 60)}`
}

const VIDEO_FORMATS = new Set(['reel', 'tiktok', 'short'])

export function isVideo(item: DashboardFeedItem): boolean {
  return (
    (item.format !== undefined && VIDEO_FORMATS.has(item.format)) || item.durationSec !== undefined
  )
}

/**
 * The shape of a post's cover: the reported ratio, else portrait for video,
 * 4:5 for a carousel, 16:9 for any other post with media. A text post with no
 * media has no cover; it is previewed as text.
 */
export function mediaAspect(item: DashboardFeedItem): DashboardFeedItem['aspectRatio'] | null {
  if (item.aspectRatio) return item.aspectRatio
  if (isVideo(item)) return '9:16'
  if (item.format === 'carousel') return '4:5'
  if (item.mediaUrl) return '16:9'

  return null
}

/** Tailwind classes for each cover ratio, written out so the compiler sees them. */
export const ASPECT_CLASSES: Record<NonNullable<DashboardFeedItem['aspectRatio']>, string> = {
  '9:16': 'aspect-[9/16]',
  '4:5': 'aspect-[4/5]',
  '16:9': 'aspect-[16/9]',
  '1:1': 'aspect-square',
}

/** The full date and time with its zone, for a title or screen reader. */
export function fullStamp(date: Date): string {
  return date.toLocaleString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

export function timeOfDay(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}
