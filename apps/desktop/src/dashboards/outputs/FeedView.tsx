import { t } from '../../i18n'

import { MediaThumb, Metrics, PlatformPill, StatusPill, Tags } from './FeedParts'
import { byScheduledTime, dateBadge, safeHref, shortStamp } from './outputFormat'
import { ExternalLink } from './Pill'

import type { DashboardFeedItem, DashboardPanelOutput } from '../schema'

type Output = Extract<DashboardPanelOutput, { kind: 'feed' }>

function Title({ item, className }: { item: DashboardFeedItem; className: string }) {
  return (
    <ExternalLink href={safeHref(item.url)} className="hover:underline">
      <span className={className}>{item.title}</span>
    </ExternalLink>
  )
}

function DateBadge({ iso }: { iso: string | undefined }) {
  const badge = dateBadge(iso)

  return (
    <div className="flex w-14 shrink-0 flex-col items-center rounded-md border border-line-control bg-surface-raised py-1.5 tabular-nums">
      {badge ? (
        <>
          <span className="text-[10px] font-medium uppercase tracking-wide text-tertiary">
            {badge.month}
          </span>
          <span className="text-[18px] font-semibold leading-tight text-main">{badge.day}</span>
          <span className="text-[10.5px] text-secondary">{badge.time}</span>
        </>
      ) : (
        <span className="py-2 text-[10.5px] text-tertiary">{t('Unscheduled')}</span>
      )}
    </div>
  )
}

/** Upcoming posts, soonest first: when, where, the draft, and how it is doing. */
function CalendarFeed({ items }: { items: DashboardFeedItem[] }) {
  return (
    <ol className="flex flex-col gap-2">
      {byScheduledTime(items).map((item) => (
        <li
          key={item.id}
          className="flex gap-3 rounded-lg border border-line-control bg-surface-sheet p-2.5"
        >
          <DateBadge iso={item.scheduledAt ?? item.publishedAt} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <PlatformPill channel={item.channel} />
              <StatusPill status={item.status} />
            </div>
            <Title item={item} className="text-[13px] font-medium text-main" />
            {item.summary && (
              <p className="line-clamp-2 text-[12px] leading-relaxed text-secondary">
                {item.summary}
              </p>
            )}
            <Metrics metrics={item.metrics} />
          </div>
          <MediaThumb url={item.mediaUrl} className="size-16" />
        </li>
      ))}
    </ol>
  )
}

/** Highlights side by side: a competitor's post, a trend, a top performer. */
function CardsFeed({ items }: { items: DashboardFeedItem[] }) {
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-2 @md:grid-cols-2">
        {items.map((item) => (
          <article
            key={item.id}
            className="flex flex-col gap-2 rounded-lg border border-line-control bg-surface-sheet p-3"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <PlatformPill channel={item.channel} />
              <StatusPill status={item.status} />
              {item.author && (
                <span className="truncate text-[11.5px] text-tertiary">{item.author}</span>
              )}
            </div>
            <MediaThumb url={item.mediaUrl} className="aspect-video w-full" />
            <Title item={item} className="text-[13.5px] font-semibold leading-snug text-main" />
            {item.summary && (
              <p className="line-clamp-3 text-[12px] leading-relaxed text-secondary">
                {item.summary}
              </p>
            )}
            <Tags tags={item.tags} />
            <div className="mt-auto">
              <Metrics metrics={item.metrics} />
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}

/** Dense triage rows: mentions, comments and DMs waiting on someone. */
function ListFeed({ items }: { items: DashboardFeedItem[] }) {
  return (
    <ul className="divide-y divide-line-control">
      {items.map((item) => {
        const stamp = shortStamp(item.publishedAt ?? item.scheduledAt)

        return (
          <li key={item.id} className="flex items-start gap-3 px-1 py-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {item.author && (
                  <span className="truncate text-[12.5px] font-medium text-main">
                    {item.author}
                  </span>
                )}
                <PlatformPill channel={item.channel} />
                <StatusPill status={item.status} />
              </div>
              <Title item={item} className="text-[12.5px] text-main" />
              {item.summary && (
                <p className="line-clamp-2 text-[12px] text-secondary">{item.summary}</p>
              )}
            </div>
            {stamp && (
              <time
                dateTime={item.publishedAt ?? item.scheduledAt}
                className="shrink-0 pt-0.5 text-[11px] tabular-nums text-tertiary"
              >
                {stamp}
              </time>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function FeedView({ output }: { output: Output }) {
  if (output.items.length === 0)
    return <div className="p-3 text-[12px] text-tertiary">{t('Nothing to show yet.')}</div>
  if (output.view === 'calendar') return <CalendarFeed items={output.items} />
  if (output.view === 'cards') return <CardsFeed items={output.items} />

  return <ListFeed items={output.items} />
}
