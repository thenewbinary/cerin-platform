import { Sparkles, Wand2 } from 'lucide-react'

import { t } from '../../i18n'
import { remixHookPrompt, stealStructurePrompt } from '../outputs/feedActions'
import { SendToBotButton } from '../outputs/FeedButtons'
import { MediaCover, MediaMeta, PlatformBadge } from '../outputs/MediaCover'
import { metricEntries, platformLabel, safeHref } from '../outputs/outputFormat'
import { ExternalLink } from '../outputs/Pill'

import { entryKey, metricLabel, outlier } from './studioModel'

import type { StudioEntry } from './studioModel'
import type { OpenAgentChat } from '../schema'

type Props = {
  top: StudioEntry[]
  radar: StudioEntry[]
  onAction: (entry: StudioEntry) => OpenAgentChat
  onInspect: (entry: StudioEntry) => void
}

const EYEBROW = 'text-[11px] font-medium uppercase tracking-[0.08em] text-tertiary'

/** The #1 outlier staged large, the rest as posters, and what competitors' hooks are doing. */
export function TopVideosSurface({ top, radar, onAction, onInspect }: Props) {
  const [lead, ...rest] = top

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {lead && <Spotlight key={entryKey(lead)} entry={lead} act={onAction(lead)} />}
      {rest.length > 0 && (
        <section className="border-t border-line-control/70 px-6 py-5">
          <h3 className={EYEBROW}>{t('Also outperforming')}</h3>
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-5 @2xl:grid-cols-4 @5xl:grid-cols-6">
            {rest.map((entry) => (
              <li key={entryKey(entry)}>
                <button
                  type="button"
                  onClick={() => onInspect(entry)}
                  className="w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
                >
                  <MediaCover item={entry.item} className="aspect-[4/5] w-full rounded-lg">
                    <PlatformBadge item={entry.item} className="left-1.5 top-1.5" />
                    <MediaMeta item={entry.item} className="bottom-1.5 right-1.5" />
                  </MediaCover>
                  <span className="mt-2 flex items-baseline gap-2 text-[12px] tabular-nums">
                    {entry.item.outlierMultiplier !== undefined && (
                      <span className="font-semibold text-status-success">
                        {outlier(entry.item.outlierMultiplier)}
                      </span>
                    )}
                    <span className="truncate text-tertiary">
                      {metricEntries(entry.item.metrics, 1).map(
                        (m) => `${m.value} ${metricLabel(m)}`,
                      )}
                    </span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 text-[12.5px] font-medium leading-snug text-main">
                    {entry.item.title}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {radar.length > 0 && <HookRadar entries={radar} onAction={onAction} />}
    </div>
  )
}

function Spotlight({ entry, act }: { entry: StudioEntry; act: OpenAgentChat }) {
  const { item } = entry
  const href = safeHref(item.url)

  return (
    <section className="grid gap-8 px-6 py-6 @3xl:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
      <MediaCover item={item} className="mx-auto aspect-[9/16] w-full max-w-[240px] rounded-xl">
        <PlatformBadge item={item} className="left-2 top-2" />
        <MediaMeta item={item} className="bottom-2 right-2" />
      </MediaCover>
      <div className="flex min-w-0 flex-col">
        <p className={EYEBROW}>{t('#1 outlier this week')}</p>
        {item.outlierMultiplier !== undefined && (
          <p className="mt-2 text-[44px] font-semibold leading-none tracking-tight text-main tabular-nums">
            {outlier(item.outlierMultiplier)}
            <span className="ml-2 text-[13px] font-normal tracking-normal text-tertiary">
              {t('the channel average')}
            </span>
          </p>
        )}
        <h2 className="mt-5 text-[22px] font-semibold leading-snug text-main">{item.title}</h2>
        {item.summary && (
          <p className="mt-2 max-w-[60ch] text-[13.5px] leading-relaxed text-secondary">
            {item.summary}
          </p>
        )}
        <dl className="mt-5 flex flex-wrap border-y border-line-control/70 py-3">
          {metricEntries(item.metrics).map((m, index) => (
            <div
              key={m.key}
              className={index > 0 ? 'border-l border-line-control/70 pl-5 pr-5' : 'pr-5'}
            >
              <dd className="text-[17px] font-semibold tabular-nums text-main">{m.value}</dd>
              <dt className="text-[11.5px] capitalize text-tertiary">{metricLabel(m)}</dt>
            </div>
          ))}
        </dl>
        {item.tags && item.tags.length > 0 && (
          <p className="mt-3 text-[12px] text-tertiary">
            {t('Hook pattern')}: <span className="text-secondary">{item.tags.join(' · ')}</span>
          </p>
        )}
        <div className="mt-auto flex flex-wrap gap-2 pt-5">
          <SendToBotButton
            variant="primary"
            prompt={() => remixHookPrompt(item)}
            onAction={act}
            icon={<Sparkles className="size-3.5" />}
          >
            {t('Remix this hook')}
          </SendToBotButton>
          {href && (
            <ExternalLink
              href={href}
              className="inline-flex h-8 items-center rounded-lg px-2.5 text-[13px] font-medium text-secondary hover:bg-state-hover hover:text-main"
            >
              {t('Open source')}
            </ExternalLink>
          )}
        </div>
      </div>
    </section>
  )
}

function HookRadar({
  entries,
  onAction,
}: {
  entries: StudioEntry[]
  onAction: (entry: StudioEntry) => OpenAgentChat
}) {
  return (
    <section className="border-t border-line-control/70 px-6 py-5">
      <h3 className={EYEBROW}>{t('Competitor hook radar')}</h3>
      <ul className="mt-2 divide-y divide-line-control/70">
        {entries.map((entry) => {
          const { item } = entry
          const href = safeHref(item.url)

          return (
            <li key={entryKey(entry)} className="flex items-center gap-4 py-3">
              <span className="w-24 shrink-0 truncate text-[12px] text-tertiary">
                {item.author ?? platformLabel(item.channel)}
              </span>
              <span className="min-w-0 flex-1">
                <ExternalLink href={href} className="hover:underline">
                  <span className="line-clamp-1 text-[13px] font-medium text-main">
                    {item.title}
                  </span>
                </ExternalLink>
                {item.summary && (
                  <span className="line-clamp-1 text-[12px] text-tertiary">{item.summary}</span>
                )}
              </span>
              {item.outlierMultiplier !== undefined && (
                <span className="text-[12px] font-semibold tabular-nums text-status-success">
                  {outlier(item.outlierMultiplier)}
                </span>
              )}
              <SendToBotButton
                variant="ghost"
                prompt={() => stealStructurePrompt(item)}
                onAction={onAction(entry)}
                icon={<Wand2 className="size-3.5" />}
              >
                {t('Steal structure')}
              </SendToBotButton>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
