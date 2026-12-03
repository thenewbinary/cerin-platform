import { Tabs } from '@base-ui/react/tabs'
import clsx from 'clsx'
import { RefreshCw, TriangleAlert } from 'lucide-react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { statusListTone, TONE_CLASSES } from '../outputs/outputFormat'

import type { StudioTab } from './studioModel'
import type { DashboardStatusListItem } from '../schema'

const TAB_LABELS: Record<StudioTab, () => string> = {
  calendar: () => t('Calendar'),
  top: () => t('Top Videos'),
  inbox: () => t('Inbox'),
  brief: () => t('Brief & Channels'),
  analytics: () => t('Analytics'),
}

const TAB =
  'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-secondary outline-none transition-colors duration-[120ms] motion-reduce:transition-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus data-[active]:bg-state-selected data-[active]:text-main'

const PILL =
  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium outline-none transition-opacity duration-[120ms] hover:opacity-80 focus-visible:ring-2 focus-visible:ring-line-focus'

/** The studio's one header row: the surfaces on the left, sync and what needs you on the right. */
export function StudioTopStrip({
  tabs,
  syncedAt,
  warning,
  pendingCount,
  onRefresh,
  onFixChannel,
  onReviewPending,
}: {
  tabs: { tab: StudioTab; count: number }[]
  syncedAt: string | null
  warning: DashboardStatusListItem | null
  pendingCount: number
  onRefresh?: () => void
  onFixChannel: (item: DashboardStatusListItem) => void
  onReviewPending: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-control/70 px-5 py-2.5">
      <Tabs.List
        aria-label={t('Studio views')}
        className="flex items-center gap-0.5 rounded-full bg-surface-sunken p-0.5"
      >
        {tabs.map(({ tab, count }) => (
          <Tabs.Tab key={tab} value={tab} className={TAB}>
            {TAB_LABELS[tab]()}
            <span className="text-[11px] tabular-nums text-tertiary">{count}</span>
          </Tabs.Tab>
        ))}
      </Tabs.List>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {warning && (
          <button
            type="button"
            onClick={() => onFixChannel(warning)}
            className={clsx(PILL, TONE_CLASSES[statusListTone(warning.status)].pill)}
          >
            <TriangleAlert aria-hidden className="size-3.5" />
            <span className="max-w-[260px] truncate">
              {[warning.label, warning.sublabel].filter(Boolean).join(' · ')}
            </span>
            <span className="underline underline-offset-2">{t('Fix')}</span>
          </button>
        )}
        {pendingCount > 0 && (
          <button
            type="button"
            onClick={onReviewPending}
            className={clsx(PILL, TONE_CLASSES.attention.pill)}
          >
            <span aria-hidden className="size-1.5 rounded-full bg-status-attention" />
            {t('{n} to approve', { n: pendingCount })}
          </button>
        )}
        {syncedAt && (
          <span className="inline-flex items-center gap-1.5 pl-1 text-[12px] text-tertiary">
            <span aria-hidden className="size-1.5 rounded-full bg-status-success" />
            {t('Synced {age}', { age: relativeTimeFromNow(syncedAt) })}
          </span>
        )}
        {onRefresh && (
          <IconButton
            size="sm"
            label={t('Ask Bot to update')}
            icon={<RefreshCw />}
            onClick={onRefresh}
          />
        )}
      </div>
    </div>
  )
}
