import clsx from 'clsx'

import { t } from '../../i18n'
import { dayKey, itemDate, sameDay, timeOfDay, weekDays } from '../outputs/calendarModel'
import { DayHeading, QuickAdd } from '../outputs/CalendarWeek'
import { MediaCover, MediaMeta, PlatformBadge } from '../outputs/MediaCover'
import {
  feedStatus,
  formatMetric,
  needsSignOff,
  platformLabel,
  TONE_CLASSES,
} from '../outputs/outputFormat'

import { entryKey, isTextOnly } from './studioModel'

import type { StudioEntry } from './studioModel'
import type { DashboardFeedItem, OpenAgentChat } from '../schema'

/** "Sign-off", "Scheduled" or "Published · 84.2K", with its status dot. */
export function StatusMeta({ item, className }: { item: DashboardFeedItem; className?: string }) {
  const status = feedStatus(item.status)
  const views = item.metrics?.views ?? item.metrics?.impressions

  if (!status) return null
  const pending = needsSignOff(item.status)
  const tone = pending ? 'attention' : status.tone

  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <span
        aria-hidden
        className={clsx('size-1.5 shrink-0 rounded-full', TONE_CLASSES[tone].dot)}
      />
      <span className={pending ? TONE_CLASSES.attention.text : undefined}>
        {pending ? t('Sign-off') : status.label}
      </span>
      {item.status?.toLowerCase() === 'published' && views !== undefined && (
        <span className="tabular-nums">· {formatMetric(views)}</span>
      )}
    </span>
  )
}

/** The post's picture at 16:10, or a typographic card for words-only posts. */
export function StudioCover({ item }: { item: DashboardFeedItem }) {
  if (isTextOnly(item))
    return (
      <div className="relative flex aspect-[16/10] w-full flex-col justify-end overflow-hidden rounded-md bg-surface-sunken p-2.5">
        <span className="absolute left-2 top-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-tertiary">
          {platformLabel(item.channel)}
        </span>
        <span className="line-clamp-3 font-serif text-[12px] italic leading-snug text-secondary">
          “{item.summary ?? item.title}”
        </span>
      </div>
    )

  return (
    <MediaCover item={item} compact className="aspect-[16/10] w-full rounded-md">
      <PlatformBadge item={item} className="left-1.5 top-1.5" />
      <MediaMeta item={item} className="bottom-1.5 right-1.5" />
    </MediaCover>
  )
}

/** One calendar entry: cover, title and status. Pressing it opens it in the inspector. */
function WeekItem({
  entry,
  selected,
  onSelect,
}: {
  entry: StudioEntry
  selected: boolean
  onSelect: (entry: StudioEntry) => void
}) {
  const { item } = entry
  const date = itemDate(item)

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(entry)}
      className={clsx(
        'flex w-full flex-col gap-1.5 rounded-lg border p-1.5 text-left outline-none transition-colors duration-[120ms] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-line-focus',
        selected
          ? 'border-transparent bg-state-selected ring-1 ring-line-focus/60'
          : 'border-transparent hover:border-line-control/70 hover:bg-state-hover',
      )}
    >
      <StudioCover item={item} />
      <span className="line-clamp-2 px-0.5 text-[12.5px] font-medium leading-snug text-main">
        {item.title}
      </span>
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 whitespace-nowrap px-0.5 text-[11px] text-tertiary">
        {date && <span className="tabular-nums">{timeOfDay(date)}</span>}
        <StatusMeta item={item} />
      </span>
    </button>
  )
}

/** Seven open day columns on hairlines; today's number is inverted and each day can take a new post. */
export function StudioWeek({
  anchor,
  today,
  byDay,
  selectedKey,
  onSelect,
  onAction,
}: {
  anchor: Date
  today: Date
  byDay: Map<string, StudioEntry[]>
  selectedKey: string | null
  onSelect: (entry: StudioEntry) => void
  onAction: OpenAgentChat
}) {
  return (
    <ol className="grid min-w-[840px] flex-1 grid-cols-7 divide-x divide-line-control/70">
      {weekDays(anchor).map((day) => (
        <li key={dayKey(day)} className="group/day flex min-w-0 flex-col">
          <div className="flex h-10 items-center justify-between gap-1 px-2.5">
            <DayHeading day={day} today={today} />
            <span
              className={clsx(
                'opacity-0 transition-opacity duration-[120ms] group-hover/day:opacity-100 focus-within:opacity-100',
                sameDay(day, today) && 'opacity-100',
              )}
            >
              <QuickAdd day={day} onAction={onAction} />
            </span>
          </div>
          <div className="flex min-h-[360px] flex-col gap-1 px-1.5 pb-3">
            {(byDay.get(dayKey(day)) ?? []).map((entry) => (
              <WeekItem
                key={entryKey(entry)}
                entry={entry}
                selected={selectedKey === entryKey(entry)}
                onSelect={onSelect}
              />
            ))}
          </div>
        </li>
      ))}
    </ol>
  )
}
