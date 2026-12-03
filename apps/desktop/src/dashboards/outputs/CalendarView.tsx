import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup } from '@base-ui/react/toggle-group'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { CalendarCard } from './CalendarCard'
import { CalendarList } from './CalendarList'
import { groupByDay, initialAnchor, rangeLabel, shiftAnchor, startOfDay } from './calendarModel'
import { CalendarMonth } from './CalendarMonth'
import { CalendarWeek } from './CalendarWeek'

import type { CalendarMode } from './calendarModel'
import type { DashboardFeedItem, OpenAgentChat } from '../schema'

const SEGMENT =
  'h-full rounded-[6px] px-3 text-[12.5px] font-medium text-secondary outline-none ' +
  'transition-colors duration-[120ms] ease-[cubic-bezier(.2,.7,.2,1)] motion-reduce:transition-none ' +
  'hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus ' +
  'data-[pressed]:bg-surface-raised data-[pressed]:text-main data-[pressed]:shadow-[0_1px_2px_rgba(0,0,0,0.08)]'

const MODES: { value: CalendarMode; label: () => string }[] = [
  { value: 'week', label: () => t('Week') },
  { value: 'month', label: () => t('Month') },
  { value: 'list', label: () => t('List') },
]

export function ModeSwitch({
  mode,
  onMode,
}: {
  mode: CalendarMode
  onMode: (mode: CalendarMode) => void
}) {
  return (
    <ToggleGroup
      value={[mode]}
      onValueChange={(value) => {
        const chosen = value[0] as CalendarMode | undefined

        if (chosen) onMode(chosen)
      }}
      aria-label={t('Calendar view')}
      className="inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg bg-surface-sunken p-[3px]"
    >
      {MODES.map((m) => (
        <Toggle key={m.value} value={m.value} className={SEGMENT}>
          {m.label()}
        </Toggle>
      ))}
    </ToggleGroup>
  )
}

/** Posts the Bot has no date for yet, kept in view rather than dropped. */
function UnscheduledStrip({
  items,
  onAction,
}: {
  items: DashboardFeedItem[]
  onAction?: OpenAgentChat
}) {
  if (items.length === 0) return null

  return (
    <section className="flex flex-col gap-2 border-t border-line-control/60 px-2 pt-3">
      <h4 className="text-[12px] font-medium text-tertiary">{t('Unscheduled')}</h4>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map((item) => (
          <div key={item.id} className="w-40 shrink-0">
            <CalendarCard item={item} onAction={onAction} />
          </div>
        ))}
      </div>
    </section>
  )
}

/**
 * The content calendar: a visual week of post cards by default, a compact
 * month, or a list. It opens on this week, or on the first planned post.
 */
export function CalendarView({
  items,
  onAction,
  today: todayProp,
}: {
  items: DashboardFeedItem[]
  onAction?: OpenAgentChat
  /** Fixed in tests; otherwise now. */
  today?: Date
}) {
  const [today] = useState(() => startOfDay(todayProp ?? new Date()))
  const [mode, setMode] = useState<CalendarMode>('week')
  const [anchor, setAnchor] = useState(() => initialAnchor(items, todayProp ?? new Date()))
  const { byDay, undated } = useMemo(() => groupByDay(items), [items])
  const unit = mode === 'month' ? 'month' : 'week'

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1">
          {mode !== 'list' && (
            <>
              <IconButton
                size="md"
                label={unit === 'month' ? t('Previous month') : t('Previous week')}
                icon={<ChevronLeft />}
                onClick={() => setAnchor((a) => shiftAnchor(mode, a, -1))}
              />
              <Button size="sm" variant="ghost" onClick={() => setAnchor(today)}>
                {t('Today')}
              </Button>
              <IconButton
                size="md"
                label={unit === 'month' ? t('Next month') : t('Next week')}
                icon={<ChevronRight />}
                onClick={() => setAnchor((a) => shiftAnchor(mode, a, 1))}
              />
              <h3
                aria-live="polite"
                className="ml-1.5 text-[13.5px] font-medium tabular-nums text-main"
              >
                {rangeLabel(mode, anchor)}
              </h3>
            </>
          )}
        </div>
        <ModeSwitch mode={mode} onMode={setMode} />
      </div>
      {mode === 'week' && (
        <CalendarWeek anchor={anchor} today={today} byDay={byDay} onAction={onAction} />
      )}
      {mode === 'month' && (
        <CalendarMonth
          anchor={anchor}
          today={today}
          byDay={byDay}
          onShowDay={(day) => {
            setAnchor(day)
            setMode('week')
          }}
        />
      )}
      {mode === 'list' && <CalendarList items={items} onAction={onAction} />}
      {mode !== 'list' && <UnscheduledStrip items={undated} onAction={onAction} />}
    </div>
  )
}
