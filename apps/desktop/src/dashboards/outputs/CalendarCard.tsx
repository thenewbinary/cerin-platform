import clsx from 'clsx'
import { CircleAlert, CircleCheck, CircleDashed, Clock, PenLine } from 'lucide-react'

import { ASPECT_CLASSES, fullStamp, itemDate, mediaAspect, timeOfDay } from './calendarModel'
import { ApprovalActions } from './FeedButtons'
import { Metrics } from './FeedParts'
import { MediaCover, MediaMeta, PlatformBadge } from './MediaCover'
import { feedStatus, needsSignOff, platformLabel, safeHref, TONE_CLASSES } from './outputFormat'
import { ExternalLink } from './Pill'

import type { DashboardFeedItem, OpenAgentChat } from '../schema'
import type { Tone } from './outputFormat'

const STATUS_ICONS: Partial<Record<Tone, typeof Clock>> = {
  attention: CircleAlert,
  neutral: Clock,
  success: CircleCheck,
  muted: PenLine,
  danger: CircleAlert,
}

/** A 22px status pill with an icon, so the state never rests on color alone. */
export function CalendarStatus({ status }: { status: string | undefined }) {
  const pill = feedStatus(status)

  if (!pill) return null
  const Icon = STATUS_ICONS[pill.tone] ?? CircleDashed

  return (
    <span
      className={clsx(
        'inline-flex h-[22px] w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium',
        TONE_CLASSES[pill.tone].pill,
      )}
    >
      <Icon aria-hidden className="size-3" />
      {pill.label}
    </span>
  )
}

/** The post's time of day, with the full date and zone for a hover or screen reader. */
export function PostTime({ item, className }: { item: DashboardFeedItem; className?: string }) {
  const date = itemDate(item)

  if (!date) return null

  return (
    <time
      dateTime={item.scheduledAt ?? item.publishedAt}
      title={fullStamp(date)}
      aria-label={fullStamp(date)}
      className={clsx('text-[12px] tabular-nums text-tertiary', className)}
    >
      {timeOfDay(date)}
    </time>
  )
}

/** One post in a week column: its cover (or a text preview), caption, time, status and sign-off. */
export function CalendarCard({
  item,
  onAction,
}: {
  item: DashboardFeedItem
  onAction?: OpenAgentChat
}) {
  const aspect = mediaAspect(item)
  const href = safeHref(item.url)

  return (
    <article className="flex flex-col gap-2 rounded-lg border border-line-control/60 bg-surface-raised p-2">
      {aspect ? (
        <ExternalLink
          href={href}
          className="block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-line-focus focus-visible:ring-offset-2"
        >
          <MediaCover item={item} className={clsx('w-full rounded-md', ASPECT_CLASSES[aspect])}>
            <PlatformBadge item={item} className="left-1.5 top-1.5" />
            <MediaMeta item={item} className="bottom-1.5 right-1.5" />
          </MediaCover>
        </ExternalLink>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="truncate text-[11px] font-medium text-tertiary">
            {[platformLabel(item.channel), item.author].filter(Boolean).join(' · ')}
          </span>
          <ExternalLink href={href} className="hover:underline">
            <span className="line-clamp-5 text-[14px] leading-5 text-main">{item.title}</span>
          </ExternalLink>
        </div>
      )}
      {aspect && (
        <ExternalLink href={href} className="hover:underline">
          <span className="line-clamp-2 text-[13px] font-medium leading-snug text-main">
            {item.title}
          </span>
        </ExternalLink>
      )}
      <div className="flex flex-col gap-1">
        <PostTime item={item} />
        <CalendarStatus status={item.status} />
      </div>
      <Metrics metrics={item.metrics} max={2} />
      {onAction && needsSignOff(item.status) && (
        <ApprovalActions item={item} onAction={onAction} compact />
      )}
    </article>
  )
}
