import clsx from 'clsx'
import { ArrowUpRight } from 'lucide-react'

import { t } from '../../i18n'

import { safeHref, statusListLabel, statusListTone, TONE_CLASSES } from './outputFormat'
import { ExternalLink, Pill } from './Pill'

import type { DashboardPanelOutput } from '../schema'

type Output = Extract<DashboardPanelOutput, { kind: 'status_list' }>

export function StatusListView({ output }: { output: Output }) {
  if (output.items.length === 0)
    return <div className="p-3 text-[12px] text-tertiary">{t('Nothing to report.')}</div>

  return (
    <ul className="divide-y divide-line-control/60">
      {output.items.map((item) => {
        const tone = statusListTone(item.status)
        const href = safeHref(item.url)

        return (
          <li key={item.id} className="flex items-center gap-3 px-1 py-2.5">
            <span
              role="img"
              aria-label={statusListLabel(item.status)}
              title={statusListLabel(item.status)}
              className={clsx('size-2 shrink-0 rounded-full', TONE_CLASSES[tone].dot)}
            />
            <div className="min-w-0 flex-1">
              <ExternalLink
                href={href}
                className="group inline-flex max-w-full items-center gap-1 hover:underline"
              >
                <span className="truncate text-[13px] text-main">{item.label}</span>
                {href && (
                  <ArrowUpRight className="h-3 w-3 shrink-0 text-tertiary group-hover:text-main" />
                )}
              </ExternalLink>
              {item.sublabel && (
                <div className="truncate text-[11.5px] text-tertiary">{item.sublabel}</div>
              )}
            </div>
            {item.value && (
              <Pill tone={tone === 'muted' ? 'neutral' : tone} className="tabular-nums">
                {item.value}
              </Pill>
            )}
          </li>
        )
      })}
    </ul>
  )
}
