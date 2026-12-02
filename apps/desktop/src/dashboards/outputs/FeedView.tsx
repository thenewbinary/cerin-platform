import clsx from 'clsx'
import { ArrowUpRight, Layers, MessageSquareReply } from 'lucide-react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { t } from '../../i18n'

import { CalendarView } from './CalendarView'
import { draftReplyPrompt, stealStructurePrompt } from './feedActions'
import { SendToBotButton } from './FeedButtons'
import { Metrics, PlatformPill, StatusPill, Tags } from './FeedParts'
import { MediaCover } from './MediaCover'
import { MediaShowcaseView, OutlierBadge } from './MediaShowcaseView'
import { safeHref, shortStamp } from './outputFormat'
import { ExternalLink } from './Pill'

import type { DashboardFeedItem, DashboardPanelOutput, OpenAgentChat } from '../schema'

type Output = Extract<DashboardPanelOutput, { kind: 'feed' }>

/** "@cerin_ai" → "CA", "Dana Lee" → "DL". */
function monogram(author: string | undefined): string {
  const words = (author ?? '')
    .replace(/^@/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)

  return (
    words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)
  ).toUpperCase()
}

/** Comments and DMs waiting on someone: who, where, what they said, and a reply the Bot can draft. */
function TriageList({ items, onAction }: { items: DashboardFeedItem[]; onAction?: OpenAgentChat }) {
  return (
    <ul className="divide-y divide-line-control/60">
      {items.map((item) => {
        const at = item.publishedAt ?? item.scheduledAt

        return (
          <li
            key={item.id}
            className={clsx(
              'relative flex items-start gap-3 py-3 pl-3 pr-1',
              item.unread &&
                'before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-action-primary',
            )}
          >
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-[11px] font-semibold text-secondary"
            >
              {monogram(item.author)}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                {item.unread && <span className="sr-only">{t('Unread')}</span>}
                {item.author && (
                  <span
                    className={clsx(
                      'truncate text-[12.5px] text-main',
                      item.unread ? 'font-semibold' : 'font-medium',
                    )}
                  >
                    {item.author}
                  </span>
                )}
                <PlatformPill channel={item.channel} />
                <StatusPill status={item.status} />
                {at && (
                  <time
                    dateTime={at}
                    title={shortStamp(at) ?? undefined}
                    className="ml-auto shrink-0 text-[11px] tabular-nums text-tertiary"
                  >
                    {relativeTimeFromNow(at)}
                  </time>
                )}
              </div>
              <ExternalLink href={safeHref(item.url)} className="hover:underline">
                <span className="line-clamp-2 text-[13px] leading-snug text-main">
                  {item.title}
                </span>
              </ExternalLink>
              {item.summary && (
                <p className="line-clamp-2 text-[12px] leading-relaxed text-tertiary">
                  {item.summary}
                </p>
              )}
              {onAction && (
                <div className="mt-1.5">
                  <SendToBotButton
                    prompt={() => draftReplyPrompt(item)}
                    onAction={onAction}
                    icon={<MessageSquareReply aria-hidden className="size-3.5" />}
                  >
                    {t('Draft reply')}
                  </SendToBotButton>
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Competitors' hooks that are working: one quiet tinted surface of editorial rows, in reported order. */
function HookRadar({ items, onAction }: { items: DashboardFeedItem[]; onAction?: OpenAgentChat }) {
  return (
    <div className="flex flex-col divide-y divide-line-control/60 rounded-lg bg-surface-sunken/50 px-4">
      {items.map((item) => {
        const href = safeHref(item.url)

        return (
          <article key={item.id} className="flex gap-3 py-4">
            {(item.mediaUrl || item.format) && (
              <MediaCover item={item} compact className="h-24 w-[54px] shrink-0 rounded-md" />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {item.author && (
                  <span className="truncate text-[12.5px] font-medium text-main">
                    {item.author}
                  </span>
                )}
                <PlatformPill channel={item.channel} />
                <OutlierBadge multiplier={item.outlierMultiplier} />
              </div>
              <blockquote className="line-clamp-3 text-[13.5px] font-medium leading-snug text-main">
                “{item.title}”
              </blockquote>
              {item.summary && (
                <p className="line-clamp-2 text-[12px] leading-relaxed text-secondary">
                  {item.summary}
                </p>
              )}
              {item.metrics && Object.keys(item.metrics).length > 0 ? (
                <Metrics metrics={item.metrics} max={3} />
              ) : (
                <span className="text-[11.5px] text-tertiary">{t('Metrics unavailable')}</span>
              )}
              <Tags tags={item.tags} />
              <div className="mt-1 flex flex-wrap items-center gap-3">
                {onAction && (
                  <SendToBotButton
                    prompt={() => stealStructurePrompt(item)}
                    onAction={onAction}
                    icon={<Layers aria-hidden className="size-3.5" />}
                  >
                    {t('Steal structure')}
                  </SendToBotButton>
                )}
                {href && (
                  <ExternalLink
                    href={href}
                    className="inline-flex items-center gap-0.5 rounded text-[12px] text-secondary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
                  >
                    {t('View source')}
                    <ArrowUpRight aria-hidden className="size-3" />
                  </ExternalLink>
                )}
              </div>
            </div>
          </article>
        )
      })}
    </div>
  )
}

export function FeedView({ output, onAction }: { output: Output; onAction?: OpenAgentChat }) {
  if (output.items.length === 0)
    return <div className="p-3 text-[12px] text-tertiary">{t('Nothing to show yet.')}</div>
  if (output.view === 'calendar') return <CalendarView items={output.items} onAction={onAction} />
  if (output.view === 'media') return <MediaShowcaseView items={output.items} onAction={onAction} />
  if (output.view === 'cards') return <HookRadar items={output.items} onAction={onAction} />

  return <TriageList items={output.items} onAction={onAction} />
}
