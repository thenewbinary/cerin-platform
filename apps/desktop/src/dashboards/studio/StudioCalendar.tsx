import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import {
  dayKey,
  fullStamp,
  initialAnchor,
  itemDate,
  rangeLabel,
  shiftAnchor,
  startOfDay,
} from '../outputs/calendarModel'
import { CalendarMonth } from '../outputs/CalendarMonth'
import { ModeSwitch } from '../outputs/CalendarView'
import { platformLabel } from '../outputs/outputFormat'

import { entryKey } from './studioModel'
import { StatusMeta, StudioCover, StudioWeek } from './StudioWeek'

import type { StudioEntry } from './studioModel'
import type { CalendarMode } from '../outputs/calendarModel'
import type { DashboardFeedItem, OpenAgentChat } from '../schema'

type Props = {
  entries: StudioEntry[]
  selectedKey: string | null
  onSelect: (entry: StudioEntry) => void
  onAction: OpenAgentChat
  /** Fixed in tests; otherwise now. */
  today?: Date
}

const FILTER =
  'inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-medium outline-none transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-line-focus'

/** The content calendar as the studio's main stage: a toolbar, then a week, month or list. */
export function StudioCalendar({ entries, selectedKey, onSelect, onAction, today: now }: Props) {
  const [today] = useState(() => startOfDay(now ?? new Date()))
  const [mode, setMode] = useState<CalendarMode>('week')
  const [anchor, setAnchor] = useState(() =>
    initialAnchor(
      entries.map((e) => e.item),
      now ?? new Date(),
    ),
  )
  const [channel, setChannel] = useState<string | null>(null)
  const channels = [...new Set(entries.flatMap((e) => platformLabel(e.item.channel) ?? []))]
  // A channel the Bot no longer reports would leave the calendar empty with no pill to clear it.
  const activeChannel = channels.find((name) => name === channel) ?? null
  const shown = activeChannel
    ? entries.filter((e) => platformLabel(e.item.channel) === activeChannel)
    : entries
  const byDay = new Map<string, StudioEntry[]>()

  for (const entry of shown) {
    const date = itemDate(entry.item)

    if (date) byDay.set(dayKey(date), [...(byDay.get(dayKey(date)) ?? []), entry])
  }
  const unit = mode === 'month' ? 'month' : 'week'

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
        <h2 aria-live="polite" className="text-[15px] font-semibold tabular-nums text-main">
          {mode === 'list' ? t('All posts') : rangeLabel(mode, anchor)}
        </h2>
        {mode !== 'list' && (
          <div className="flex items-center">
            <IconButton
              size="sm"
              label={unit === 'month' ? t('Previous month') : t('Previous week')}
              icon={<ChevronLeft />}
              onClick={() => setAnchor((a) => shiftAnchor(mode, a, -1))}
            />
            <Button size="xs" variant="ghost" onClick={() => setAnchor(today)}>
              {t('Today')}
            </Button>
            <IconButton
              size="sm"
              label={unit === 'month' ? t('Next month') : t('Next week')}
              icon={<ChevronRight />}
              onClick={() => setAnchor((a) => shiftAnchor(mode, a, 1))}
            />
          </div>
        )}
        <ModeSwitch mode={mode} onMode={setMode} />
        {channels.length > 1 && (
          <div role="group" aria-label={t('Channel')} className="ml-auto flex flex-wrap gap-1">
            {[null, ...channels].map((name) => (
              <button
                key={name ?? 'all'}
                type="button"
                aria-pressed={activeChannel === name}
                onClick={() => setChannel(name)}
                className={clsx(
                  FILTER,
                  activeChannel === name
                    ? 'bg-state-selected text-main'
                    : 'text-tertiary hover:bg-state-hover hover:text-secondary',
                )}
              >
                {name ?? t('All')}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex min-h-0 overflow-x-auto border-t border-line-control/70">
        {mode === 'week' && (
          <StudioWeek
            anchor={anchor}
            today={today}
            byDay={byDay}
            selectedKey={selectedKey}
            onSelect={onSelect}
            onAction={onAction}
          />
        )}
        {mode === 'month' && (
          <div className="min-w-0 flex-1 px-3 py-2">
            <CalendarMonth
              anchor={anchor}
              today={today}
              byDay={itemsByDay(byDay)}
              onShowDay={(day) => {
                setAnchor(day)
                setMode('week')
              }}
            />
          </div>
        )}
        {mode === 'list' && (
          <StudioList entries={shown} selectedKey={selectedKey} onSelect={onSelect} />
        )}
      </div>
    </div>
  )
}

const itemsByDay = (byDay: Map<string, StudioEntry[]>) =>
  new Map<string, DashboardFeedItem[]>(
    [...byDay].map(([day, entries]) => [day, entries.map((e) => e.item)]),
  )

function StudioList({
  entries,
  selectedKey,
  onSelect,
}: {
  entries: StudioEntry[]
  selectedKey: string | null
  onSelect: (entry: StudioEntry) => void
}) {
  return (
    <ul className="min-w-0 flex-1 divide-y divide-line-control/70">
      {entries.map((entry) => {
        const date = itemDate(entry.item)

        return (
          <li key={entryKey(entry)}>
            <button
              type="button"
              aria-pressed={selectedKey === entryKey(entry)}
              onClick={() => onSelect(entry)}
              className="grid w-full grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-4 px-5 py-2.5 text-left outline-none transition-colors duration-[120ms] hover:bg-state-hover focus-visible:bg-state-hover aria-pressed:bg-state-selected"
            >
              <StudioCover item={entry.item} />
              <span className="min-w-0">
                <span className="line-clamp-1 text-[13px] font-medium text-main">
                  {entry.item.title}
                </span>
                <span className="mt-0.5 block text-[12px] tabular-nums text-tertiary">
                  {[platformLabel(entry.item.channel), date && fullStamp(date)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <StatusMeta item={entry.item} className="text-[12px] text-tertiary" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
