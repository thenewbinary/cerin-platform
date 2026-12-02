import clsx from 'clsx'
import { Plus } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { CalendarCard } from './CalendarCard'
import { dayKey, sameDay, weekDays } from './calendarModel'
import { quickAddPrompt } from './feedActions'

import type { DashboardFeedItem, OpenAgentChat } from '../schema'

export function DayHeading({ day, today }: { day: Date; today: Date }) {
  const isToday = sameDay(day, today)

  return (
    <span className="flex items-baseline gap-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-tertiary">
      {day.toLocaleDateString(undefined, { weekday: 'short' })}
      <span
        aria-current={isToday ? 'date' : undefined}
        className={clsx(
          'inline-flex min-w-5 items-center justify-center rounded-full px-1 text-[13px] tabular-nums',
          isToday ? 'bg-action-primary text-inverse' : 'text-main',
        )}
      >
        {day.getDate()}
      </span>
    </span>
  )
}

export function QuickAdd({ day, onAction }: { day: Date; onAction: OpenAgentChat }) {
  const date = day.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <IconButton
      size="sm"
      label={t('Add a post on {date}', { date })}
      icon={<Plus />}
      onClick={() => onAction(quickAddPrompt(day), { send: false })}
    />
  )
}

/**
 * Seven open day columns, Monday first, divided by hairlines. Narrow panels
 * scroll sideways so every day keeps a readable width.
 */
export function CalendarWeek({
  anchor,
  today,
  byDay,
  onAction,
}: {
  anchor: Date
  today: Date
  byDay: Map<string, DashboardFeedItem[]>
  onAction?: OpenAgentChat
}) {
  return (
    <div className="overflow-x-auto">
      <ol className="grid min-w-[980px] grid-cols-7 divide-x divide-line-control/60">
        {weekDays(anchor).map((day) => {
          const posts = byDay.get(dayKey(day)) ?? []

          return (
            <li
              key={dayKey(day)}
              className={clsx(
                'flex min-w-0 flex-col',
                sameDay(day, today) && 'bg-state-selected/40',
              )}
            >
              <div className="flex h-11 items-center justify-between gap-1 border-b border-line-control/60 px-2">
                <DayHeading day={day} today={today} />
                {onAction && <QuickAdd day={day} onAction={onAction} />}
              </div>
              <div className="flex min-h-[440px] flex-col gap-2 px-2 py-2">
                {posts.map((item) => (
                  <CalendarCard key={item.id} item={item} onAction={onAction} />
                ))}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
