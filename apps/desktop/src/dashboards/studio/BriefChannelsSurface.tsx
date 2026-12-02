import clsx from 'clsx'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { t } from '../../i18n'
import { fixChannelPrompt } from '../outputs/feedActions'
import {
  briefTone,
  safeHref,
  statusListLabel,
  statusListTone,
  TONE_CLASSES,
} from '../outputs/outputFormat'
import { ExternalLink } from '../outputs/Pill'

import type { StudioData } from './studioModel'
import type { DashboardPanel, OpenAgentChat } from '../schema'
import type { ReactNode } from 'react'

const EYEBROW = 'text-[11px] font-medium uppercase tracking-[0.08em] text-tertiary'

// Links in a Bot's prose open in the browser, so only web and mail links stay links.
const renderSafeLink = (href: string, children: ReactNode): ReactNode | null =>
  /^(https?:|mailto:)/i.test(href) ? null : <>{children}</>

/** The week's brief as an editorial page, beside the ledger of connected channels. */
export function BriefChannelsSurface({
  brief,
  channels,
  onAction,
}: {
  brief: StudioData['brief']
  channels: StudioData['channels']
  onAction: (panel: DashboardPanel) => OpenAgentChat
}) {
  return (
    <div className="grid min-h-0 flex-1 overflow-y-auto @4xl:grid-cols-[minmax(0,1fr)_340px]">
      {brief && (
        <article className="px-8 py-7">
          <p className={EYEBROW}>{brief.output.title}</p>
          {brief.output.headline && (
            <h2 className="mt-2 max-w-[38ch] text-[24px] font-semibold leading-tight text-main">
              {brief.output.headline}
            </h2>
          )}
          {brief.output.highlights && brief.output.highlights.length > 0 && (
            <dl className="mt-6 flex flex-wrap gap-y-4 border-y border-line-control/70 py-4">
              {brief.output.highlights.map((h, index) => (
                <div
                  key={`${h.label}-${String(index)}`}
                  className={clsx(
                    'flex flex-col pr-6',
                    index > 0 && 'border-l border-line-control/70 pl-6',
                  )}
                >
                  <dt className="order-last text-[12px] text-tertiary">{h.label}</dt>
                  <dd
                    className={clsx(
                      'text-[24px] font-medium leading-none tabular-nums',
                      TONE_CLASSES[briefTone(h.tone)].text,
                    )}
                  >
                    {h.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <MessageResponse
            className="mt-6 max-w-[68ch] text-[14px] leading-relaxed text-secondary"
            streaming={false}
            disableRawHtml
            renderLink={renderSafeLink}
          >
            {brief.output.bodyMarkdown}
          </MessageResponse>
          {brief.output.sources && brief.output.sources.length > 0 && (
            <footer className="mt-8 border-t border-line-control/70 pt-4">
              <p className={EYEBROW}>{t('Sources')}</p>
              <ol className="mt-2 flex flex-col gap-1 text-[12.5px] text-secondary">
                {brief.output.sources.map((source, index) => (
                  <li key={`${source.label}-${String(index)}`} className="flex gap-2">
                    <span className="w-4 shrink-0 tabular-nums text-tertiary">{index + 1}</span>
                    <ExternalLink
                      href={safeHref(source.url)}
                      className="hover:text-main hover:underline"
                    >
                      {source.label}
                    </ExternalLink>
                    {source.count !== undefined && (
                      <span className="tabular-nums text-tertiary">· {source.count}</span>
                    )}
                  </li>
                ))}
              </ol>
            </footer>
          )}
        </article>
      )}
      {channels && (
        <section className="border-line-control/70 px-6 py-7 @4xl:border-l">
          <h3 className={EYEBROW}>{t('Channels')}</h3>
          <ul className="mt-3 divide-y divide-line-control/70 border-y border-line-control/70">
            {channels.items.map((item) => {
              const tone = statusListTone(item.status)
              const failing = item.status === 'error' || item.status === 'warn'

              return (
                <li key={item.id} className="flex items-center gap-3 py-3">
                  <span
                    aria-hidden
                    className={clsx('size-2 shrink-0 rounded-full', TONE_CLASSES[tone].dot)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-main">
                      {item.label}
                    </span>
                    <span className="block truncate text-[12px] text-tertiary">
                      {item.sublabel ?? statusListLabel(item.status)}
                    </span>
                  </span>
                  {item.value && (
                    <span className="text-[12px] tabular-nums text-secondary">{item.value}</span>
                  )}
                  {failing && (
                    <button
                      type="button"
                      onClick={() => onAction(channels.panel)(fixChannelPrompt(item))}
                      className={clsx(
                        'rounded text-[12px] font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus',
                        TONE_CLASSES[tone].text,
                      )}
                    >
                      {t('Fix')}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
