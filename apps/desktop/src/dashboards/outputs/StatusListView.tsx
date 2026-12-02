import clsx from 'clsx'
import { ArrowUpRight, Wrench } from 'lucide-react'

import { t } from '../../i18n'

import { fixChannelPrompt } from './feedActions'
import { SendToBotButton } from './FeedButtons'
import { safeHref, statusListLabel, statusListTone, TONE_CLASSES } from './outputFormat'
import { ExternalLink, Pill } from './Pill'

import type { DashboardPanelOutput, OpenAgentChat } from '../schema'

type Output = Extract<DashboardPanelOutput, { kind: 'status_list' }>

/**
 * Connected channels as one compact band: healthy accounts stay quiet, and a
 * failing one is tinted and offers its fix in place. The band wraps, and the
 * rule left of the first account on each line is clipped away.
 */
export function StatusListView({ output, onAction }: { output: Output; onAction?: OpenAgentChat }) {
  if (output.items.length === 0)
    return <div className="p-3 text-[12px] text-tertiary">{t('Nothing to report.')}</div>

  return (
    <div className="overflow-hidden border-t border-line-control/60">
      <ul className="-ml-px flex flex-wrap">
        {output.items.map((item) => {
          const tone = statusListTone(item.status)
          const href = safeHref(item.url)
          const broken = item.status === 'warn' || item.status === 'error'

          return (
            <li
              key={item.id}
              className={clsx(
                'flex min-w-[200px] flex-1 flex-col gap-1.5 border-l border-line-control/60 px-3 py-2.5',
                broken &&
                  (item.status === 'error' ? 'bg-status-danger/10' : 'bg-status-warning/10'),
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  role="img"
                  aria-label={statusListLabel(item.status)}
                  title={statusListLabel(item.status)}
                  className={clsx('size-2 shrink-0 rounded-full', TONE_CLASSES[tone].dot)}
                />
                <ExternalLink
                  href={href}
                  className="group inline-flex min-w-0 items-center gap-1 hover:underline"
                >
                  <span className="truncate text-[13px] font-medium text-main">{item.label}</span>
                  {href && (
                    <ArrowUpRight className="h-3 w-3 shrink-0 text-tertiary group-hover:text-main" />
                  )}
                </ExternalLink>
                {item.value && (
                  <Pill tone={broken ? tone : 'muted'} className="ml-auto tabular-nums">
                    {item.value}
                  </Pill>
                )}
              </div>
              {item.sublabel && (
                <div
                  className={clsx(
                    'truncate text-[11.5px]',
                    broken ? TONE_CLASSES[tone].text : 'text-tertiary',
                  )}
                >
                  {item.sublabel}
                </div>
              )}
              {broken && onAction && (
                <SendToBotButton
                  prompt={() => fixChannelPrompt(item)}
                  onAction={onAction}
                  icon={<Wrench aria-hidden className="size-3.5" />}
                  className="w-fit"
                >
                  {t('Fix with Bot')}
                </SendToBotButton>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
