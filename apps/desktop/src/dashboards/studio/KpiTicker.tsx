import clsx from 'clsx'

import { t } from '../../i18n'
import { briefTone, statusListLabel, statusListTone, TONE_CLASSES } from '../outputs/outputFormat'

import type { StudioData } from './studioModel'

/** The brief's headline numbers in one ruled line, with each channel's health as a dot. */
export function KpiTicker({ data }: { data: StudioData }) {
  const highlights = data.brief?.output.highlights?.slice(0, 4) ?? []
  const channels = data.channels?.items ?? []

  if (highlights.length === 0 && channels.length === 0) return null

  return (
    <div className="flex h-12 shrink-0 items-center border-b border-line-control/70 px-5">
      <dl className="flex min-w-0 flex-1 items-center overflow-x-auto">
        {highlights.map((h, index) => (
          <div
            key={h.label}
            className={clsx(
              'flex shrink-0 items-baseline gap-2 pr-5',
              index > 0 && 'border-l border-line-control/70 pl-5',
            )}
          >
            <dt className="order-last text-[12px] text-tertiary">{h.label}</dt>
            <dd
              className={clsx(
                'text-[15px] font-semibold tabular-nums tracking-tight',
                TONE_CLASSES[briefTone(h.tone)].text,
              )}
            >
              {h.value}
            </dd>
          </div>
        ))}
      </dl>
      {channels.length > 0 && (
        <ul
          aria-label={t('Channel health')}
          className="ml-4 hidden shrink-0 items-center gap-3 @4xl:flex"
        >
          {channels.map((channel) => (
            <li
              key={channel.id}
              title={`${channel.label} · ${statusListLabel(channel.status)}`}
              className="flex items-center gap-1 text-[11px] text-tertiary"
            >
              <span
                aria-hidden
                className={clsx(
                  'size-1.5 rounded-full',
                  TONE_CLASSES[statusListTone(channel.status)].dot,
                )}
              />
              {channel.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
