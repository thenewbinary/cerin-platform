import clsx from 'clsx'

import { t } from '../../i18n'
import { formatDuration } from '../outputs/calendarModel'
import { MediaCover } from '../outputs/MediaCover'
import { formatMetric } from '../outputs/outputFormat'

import { entryKey, outlier } from './studioModel'

import type { StudioEntry } from './studioModel'

/** The top posts docked under the calendar: four thumbnails that open in the inspector. */
export function BestStrip({
  entries,
  selectedKey,
  onSelect,
  onViewAll,
}: {
  entries: StudioEntry[]
  selectedKey: string | null
  onSelect: (entry: StudioEntry) => void
  onViewAll: () => void
}) {
  if (entries.length === 0) return null
  const best = entries[0].item.outlierMultiplier

  return (
    <section className="border-t border-line-control/70 px-5 py-4">
      <div className="mb-3 flex items-baseline gap-3">
        <h3 className="text-[13px] font-semibold text-main">{t('Best performing videos')}</h3>
        {best !== undefined && (
          <span className="text-[12px] tabular-nums text-tertiary">
            {t('{x} top outlier', { x: outlier(best) })}
          </span>
        )}
        <button
          type="button"
          onClick={onViewAll}
          className="ml-auto rounded text-[12px] font-medium text-secondary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          {t('View all →')}
        </button>
      </div>
      <ul className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {entries.slice(0, 4).map((entry) => {
          const { item } = entry
          const views = item.metrics?.views ?? item.metrics?.impressions
          // Beside the numbers, not over the thumbnail: a "7 slides" pill would clip at this size.
          const length =
            formatDuration(item.durationSec) ??
            (item.slideCount !== undefined ? t('{n} slides', { n: item.slideCount }) : null)

          return (
            <li key={entryKey(entry)}>
              <button
                type="button"
                aria-pressed={selectedKey === entryKey(entry)}
                onClick={() => onSelect(entry)}
                className={clsx(
                  'flex w-full gap-3 rounded-lg p-1.5 text-left outline-none transition-colors duration-[120ms] hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
                  selectedKey === entryKey(entry) && 'bg-state-selected ring-1 ring-line-focus/60',
                )}
              >
                <MediaCover
                  item={item}
                  compact
                  className="aspect-[9/16] w-14 shrink-0 rounded-md"
                />
                <span className="flex min-w-0 flex-col justify-center gap-1">
                  <span className="flex flex-wrap items-center gap-x-2 text-[12px] tabular-nums">
                    {item.outlierMultiplier !== undefined && (
                      <span className="font-semibold text-status-success">
                        {outlier(item.outlierMultiplier)}
                      </span>
                    )}
                    {views !== undefined && (
                      <span className="text-tertiary">
                        {t('{n} views', { n: formatMetric(views) })}
                      </span>
                    )}
                    {length && <span className="text-tertiary">{length}</span>}
                  </span>
                  <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-main">
                    {item.title}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
