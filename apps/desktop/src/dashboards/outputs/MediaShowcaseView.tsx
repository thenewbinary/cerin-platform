import clsx from 'clsx'
import { Sparkles } from 'lucide-react'

import { t } from '../../i18n'

import { ASPECT_CLASSES, mediaAspect } from './calendarModel'
import { remixHookPrompt } from './feedActions'
import { SendToBotButton } from './FeedButtons'
import { Metrics } from './FeedParts'
import { MediaCover, MediaMeta, PlatformBadge } from './MediaCover'
import { safeHref } from './outputFormat'
import { ExternalLink } from './Pill'

import type { DashboardFeedItem, OpenAgentChat } from '../schema'

/** "4.2x avg": how far a post beat its channel's usual for the same format. */
export function OutlierBadge({ multiplier }: { multiplier: number | undefined }) {
  if (multiplier === undefined || !Number.isFinite(multiplier) || multiplier <= 0) return null
  const n = multiplier.toLocaleString(undefined, { maximumFractionDigits: 1 })

  return (
    <span
      title={t("{n}x this channel's average for the same format", { n })}
      className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md bg-white px-1.5 text-[11px] font-semibold tabular-nums text-black"
    >
      {t('{n}x avg', { n })}
    </span>
  )
}

const STAGE_WIDTHS: Partial<Record<string, string>> = { '9:16': 'w-[180px]', '4:5': 'w-[256px]' }

/** The art centred in a 320px matte: 9:16 at 180 wide, 4:5 at 256, anything else to the stage. */
function Stage({ item }: { item: DashboardFeedItem }) {
  const aspect = mediaAspect(item) ?? '4:5'
  const width = STAGE_WIDTHS[aspect] ?? 'w-full'

  return (
    <ExternalLink
      href={safeHref(item.url)}
      className="group block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-line-focus focus-visible:ring-offset-2"
    >
      <div className="relative flex h-[320px] items-center justify-center overflow-hidden rounded-xl bg-surface-sunken ring-1 ring-transparent transition-shadow duration-[120ms] ease-[cubic-bezier(.2,.7,.2,1)] group-hover:ring-line-control motion-reduce:transition-none">
        <MediaCover
          item={item}
          className={clsx('max-h-full max-w-full rounded-lg', width, ASPECT_CLASSES[aspect])}
        />
        <PlatformBadge item={item} className="left-2 top-2" />
        <span className="absolute right-2 top-2">
          <OutlierBadge multiplier={item.outlierMultiplier} />
        </span>
        <MediaMeta item={item} className="bottom-2 left-2" />
      </div>
    </ExternalLink>
  )
}

/**
 * Best performing videos and posts: large covers on a quiet matte, the numbers
 * and hook beneath, and a way to turn a winner into next week's draft. Four
 * across in a wide panel; a snapping gallery in a narrow one.
 */
export function MediaShowcaseView({
  items,
  onAction,
}: {
  items: DashboardFeedItem[]
  onAction?: OpenAgentChat
}) {
  return (
    <div className="@container">
      <ul className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 @4xl:grid @4xl:grid-cols-4 @4xl:overflow-visible @4xl:pb-0">
        {items.map((item) => (
          <li key={item.id} className="flex w-[248px] shrink-0 snap-start flex-col @4xl:w-auto">
            <Stage item={item} />
            <div className="mt-3">
              <Metrics metrics={item.metrics} max={2} />
            </div>
            <ExternalLink href={safeHref(item.url)} className="mt-2 hover:underline">
              <span className="line-clamp-2 text-[14px] font-medium leading-snug text-main">
                {item.title}
              </span>
            </ExternalLink>
            {onAction && (
              <div className="mt-3">
                <SendToBotButton
                  prompt={() => remixHookPrompt(item)}
                  onAction={onAction}
                  icon={<Sparkles aria-hidden className="size-3.5" />}
                >
                  {t('Remix hook')}
                </SendToBotButton>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
