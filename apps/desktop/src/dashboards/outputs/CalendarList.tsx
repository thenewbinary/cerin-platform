import { t } from '../../i18n'

import { CalendarStatus } from './CalendarCard'
import { fullStamp, itemDate } from './calendarModel'
import { ApprovalActions } from './FeedButtons'
import { Metrics, PlatformPill } from './FeedParts'
import { MediaCover } from './MediaCover'
import { byScheduledTime, needsSignOff, safeHref, shortStamp } from './outputFormat'
import { ExternalLink } from './Pill'

import type { DashboardFeedItem, OpenAgentChat } from '../schema'

/** Every post as a row, soonest first and undated last: the agenda for working through sign-offs. */
export function CalendarList({
  items,
  onAction,
}: {
  items: DashboardFeedItem[]
  onAction?: OpenAgentChat
}) {
  return (
    <ol className="divide-y divide-line-control/60">
      {byScheduledTime(items).map((item) => {
        const date = itemDate(item)

        return (
          <li key={item.id} className="flex min-h-16 items-center gap-3 px-1 py-2">
            <MediaCover item={item} compact className="size-12 shrink-0 rounded-md" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                <PlatformPill channel={item.channel} />
                <ExternalLink href={safeHref(item.url)} className="min-w-0 hover:underline">
                  <span className="block truncate text-[13px] font-medium text-main">
                    {item.title}
                  </span>
                </ExternalLink>
              </div>
              {item.summary && (
                <p className="truncate text-[12px] text-secondary">{item.summary}</p>
              )}
              <Metrics metrics={item.metrics} max={3} />
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {date ? (
                <time
                  dateTime={item.scheduledAt ?? item.publishedAt}
                  title={fullStamp(date)}
                  className="text-[12px] tabular-nums text-secondary"
                >
                  {shortStamp(item.scheduledAt ?? item.publishedAt)}
                </time>
              ) : (
                <span className="text-[12px] text-tertiary">{t('Unscheduled')}</span>
              )}
              <CalendarStatus status={item.status} />
            </div>
            {onAction && needsSignOff(item.status) && (
              <ApprovalActions item={item} onAction={onAction} />
            )}
          </li>
        )
      })}
    </ol>
  )
}
