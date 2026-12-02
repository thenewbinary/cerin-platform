import clsx from 'clsx'

import { t } from '../../i18n'

import { dayKey, itemDate, monthWeeks, sameDay, timeOfDay } from './calendarModel'
import { MediaCover } from './MediaCover'
import { feedStatus, safeHref, TONE_CLASSES } from './outputFormat'
import { ExternalLink } from './Pill'

import type { DashboardFeedItem } from '../schema'

const PER_DAY = 3

function MonthEntry({ item }: { item: DashboardFeedItem }) {
  const date = itemDate(item)
  const status = feedStatus(item.status)

  return (
    <ExternalLink href={safeHref(item.url)} className="block rounded-md hover:bg-state-hover">
      <span className="flex min-w-0 items-center gap-1.5 py-0.5">
        <MediaCover item={item} compact className="size-8 shrink-0 rounded" />
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1 text-[11px] tabular-nums text-tertiary">
            {status && (
              <span
                role="img"
                aria-label={status.label}
                title={status.label}
                className={clsx('size-1.5 shrink-0 rounded-full', TONE_CLASSES[status.tone].dot)}
              />
            )}
            {date && timeOfDay(date)}
          </span>
          <span className="truncate text-[12px] text-main">{item.title}</span>
        </span>
      </span>
    </ExternalLink>
  )
}

/** A compact month: three posts a day, then a count that opens that day's week. */
export function CalendarMonth({
  anchor,
  today,
  byDay,
  onShowDay,
}: {
  anchor: Date
  today: Date
  byDay: Map<string, DashboardFeedItem[]>
  onShowDay: (day: Date) => void
}) {
  const weeks = monthWeeks(anchor)

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[840px]">
        <div className="grid grid-cols-7 border-b border-line-control/60">
          {weeks[0].map((day) => (
            <span
              key={dayKey(day)}
              className="px-2 py-2 text-[11px] font-medium uppercase tracking-[0.06em] text-tertiary"
            >
              {day.toLocaleDateString(undefined, { weekday: 'short' })}
            </span>
          ))}
        </div>
        <ol className="grid grid-cols-7">
          {weeks.flat().map((day) => {
            const posts = byDay.get(dayKey(day)) ?? []
            const inMonth = day.getMonth() === anchor.getMonth()
            const isToday = sameDay(day, today)

            return (
              <li
                key={dayKey(day)}
                className={clsx(
                  'flex min-h-28 min-w-0 flex-col gap-1 border-b border-r border-line-control/60 p-1.5 [&:nth-child(7n)]:border-r-0',
                  isToday && 'bg-state-selected/40',
                )}
              >
                <span
                  aria-current={isToday ? 'date' : undefined}
                  className={clsx(
                    'inline-flex size-5 items-center justify-center rounded-full text-[12px] tabular-nums',
                    isToday && 'bg-action-primary text-inverse',
                    !isToday && (inMonth ? 'text-main' : 'text-tertiary/60'),
                  )}
                >
                  {day.getDate()}
                </span>
                {posts.slice(0, PER_DAY).map((item) => (
                  <MonthEntry key={item.id} item={item} />
                ))}
                {posts.length > PER_DAY && (
                  <button
                    type="button"
                    onClick={() => onShowDay(day)}
                    className="w-fit rounded px-1 text-[11px] font-medium text-secondary outline-none transition-colors duration-[120ms] ease-[cubic-bezier(.2,.7,.2,1)] hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus motion-reduce:transition-none"
                  >
                    {t('+{count} more', { count: posts.length - PER_DAY })}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
