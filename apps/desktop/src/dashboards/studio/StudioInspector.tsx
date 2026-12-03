import clsx from 'clsx'
import { ArrowUpRight, Pencil, Sparkles, Wand2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ASPECT_CLASSES, fullStamp, itemDate, mediaAspect } from '../outputs/calendarModel'
import { editPrompt, remixHookPrompt, stealStructurePrompt } from '../outputs/feedActions'
import { SendToBotButton } from '../outputs/FeedButtons'
import { MediaCover, MediaMeta, PlatformBadge } from '../outputs/MediaCover'
import {
  feedStatus,
  formatLabel,
  metricEntries,
  needsSignOff,
  platformLabel,
  safeHref,
} from '../outputs/outputFormat'
import { ExternalLink, Pill } from '../outputs/Pill'

import { hostOf, isMongoObjectId, isTextOnly, metricLabel, outlier } from './studioModel'
import { ApproveScheduleButton, PublishNowButton } from './StudioPostActions'

import type { StudioEntry } from './studioModel'
import type { StudioPostBackend } from './StudioPostActions'
import type { DashboardFeedItem, OpenAgentChat } from '../schema'
import type { ReactNode } from 'react'

// A quiet action that leaves the app, sized like a small ghost Button.
const LINK_BUTTON =
  'inline-flex h-8 flex-1 items-center justify-center gap-2 rounded-lg px-2.5 text-[13px] font-medium text-secondary outline-none transition-colors duration-150 hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus'

const TALL = new Set(['9:16', '4:5'])

function Stage({ item }: { item: DashboardFeedItem }) {
  if (isTextOnly(item))
    return (
      <div className="rounded-xl bg-surface-sunken px-5 py-6">
        <p className="font-serif text-[17px] italic leading-relaxed text-main">
          “{item.summary ?? item.title}”
        </p>
      </div>
    )
  const aspect = mediaAspect(item) ?? '16:9'

  return (
    <div className="flex justify-center overflow-hidden rounded-xl bg-surface-sunken">
      <MediaCover
        item={item}
        className={clsx(
          ASPECT_CLASSES[aspect],
          TALL.has(aspect) ? 'h-[300px]' : 'max-h-[300px] w-full',
        )}
      >
        <PlatformBadge item={item} className="left-2 top-2" />
        {item.outlierMultiplier !== undefined && (
          <span className="absolute right-2 top-2 inline-flex h-5 items-center rounded-md bg-black/70 px-1.5 text-[11px] font-semibold tabular-nums text-white">
            {outlier(item.outlierMultiplier)}
          </span>
        )}
        <MediaMeta item={item} className="bottom-2 right-2" />
      </MediaCover>
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 py-2">
      <dt className="text-tertiary">{label}</dt>
      <dd className="min-w-0 text-main">{children}</dd>
    </div>
  )
}

/** The selected post, large: its picture, what it is, its numbers, and the one or two things to do next. */
export function StudioInspector({
  entry,
  onAction,
  ...backend
}: {
  entry: StudioEntry | null
  onAction: (entry: StudioEntry) => OpenAgentChat
} & StudioPostBackend) {
  return (
    <aside
      aria-label={t('Inspector')}
      className="flex w-[340px] shrink-0 flex-col border-l border-line-control/70 bg-surface/40 xl:w-[370px]"
    >
      {entry ? (
        <InspectorBody
          key={`${entry.panel.id}:${entry.item.id}`}
          entry={entry}
          act={onAction(entry)}
          backend={backend}
        />
      ) : (
        <p className="m-auto px-8 text-center text-[12.5px] text-tertiary">
          {t('Select a post to see it here.')}
        </p>
      )}
    </aside>
  )
}

function InspectorBody({
  entry,
  act,
  backend,
}: {
  entry: StudioEntry
  act: OpenAgentChat
  backend: StudioPostBackend
}) {
  const { item } = entry
  const status = feedStatus(item.status)
  const date = itemDate(item)
  const href = safeHref(item.url)
  const metrics = metricEntries(item.metrics, 3).map((m) => `${m.value} ${metricLabel(m)}`)

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <Stage item={item} />
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] tabular-nums text-tertiary">
          {status && (
            <Pill tone={needsSignOff(item.status) ? 'attention' : status.tone}>{status.label}</Pill>
          )}
          {date && fullStamp(date)}
        </div>
        <h2 className="mt-3 text-[16px] font-semibold leading-snug text-main">{item.title}</h2>
        {item.summary && !isTextOnly(item) && (
          <p className="mt-1.5 text-[13px] leading-relaxed text-secondary">{item.summary}</p>
        )}
        <dl className="mt-4 divide-y divide-line-control/70 border-y border-line-control/70 text-[12.5px]">
          {item.channel && <Row label={t('Channel')}>{platformLabel(item.channel)}</Row>}
          {item.format && <Row label={t('Format')}>{formatLabel(item.format)}</Row>}
          {item.author && <Row label={t('Author')}>{item.author}</Row>}
          {metrics.length > 0 && <Row label={t('Results')}>{metrics.join(' · ')}</Row>}
          {href && (
            <Row label={t('Source')}>
              <ExternalLink
                href={href}
                className="inline-flex items-center gap-1 text-main underline-offset-2 hover:underline"
              >
                {hostOf(href)}
                <ArrowUpRight aria-hidden className="size-3" />
              </ExternalLink>
            </Row>
          )}
        </dl>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line-control/70 p-4">
        <Actions entry={entry} act={act} href={href} backend={backend} />
      </div>
    </>
  )
}

function Actions({
  entry,
  act,
  href,
  backend,
}: {
  entry: StudioEntry
  act: OpenAgentChat
  href: string | null
  backend: StudioPostBackend
}) {
  const { item } = entry
  const { teamId, onRefreshDashboard } = backend
  const status = item.status?.toLowerCase()
  const source = href && (
    <ExternalLink href={href} className={LINK_BUTTON}>
      <ArrowUpRight aria-hidden className="size-3.5" />
      {entry.source === 'radar' ? t('View source') : t('Open source')}
    </ExternalLink>
  )

  if (needsSignOff(item.status))
    return (
      <>
        <ApproveScheduleButton item={item} act={act} {...backend} />
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          onClick={() => act(editPrompt(item), { send: false })}
        >
          <Pencil className="size-3.5" />
          {t('Ask Bot to revise')}
        </Button>
      </>
    )
  if (entry.source === 'radar')
    return (
      <>
        <SendToBotButton
          variant="primary"
          prompt={() => stealStructurePrompt(item)}
          onAction={act}
          icon={<Wand2 className="size-3.5" />}
          className="flex-1"
        >
          {t('Steal structure')}
        </SendToBotButton>
        {source}
      </>
    )
  if (entry.source === 'top' || status === 'published')
    return (
      <>
        <SendToBotButton
          variant="primary"
          prompt={() => remixHookPrompt(item)}
          onAction={act}
          icon={<Sparkles className="size-3.5" />}
          className="flex-1"
        >
          {t('Remix this hook')}
        </SendToBotButton>
        {source}
      </>
    )

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="flex-1"
        onClick={() => act(editPrompt(item), { send: false })}
      >
        <Pencil className="size-3.5" />
        {t('Edit with Bot')}
      </Button>
      {teamId && isMongoObjectId(item.id) && (status === 'scheduled' || status === 'failed') ? (
        <PublishNowButton
          item={item}
          act={act}
          teamId={teamId}
          retry={status === 'failed'}
          onRefreshDashboard={onRefreshDashboard}
        />
      ) : (
        source
      )}
    </>
  )
}
