import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n/index.ts'

import { HomeCard, HomeEmpty } from './businessHomeCards.tsx'
import { HomeChart } from './businessHomeChart.tsx'
import { homeExact } from './businessHomeChartGeometry.ts'
import { homeTime, homeXLabel } from './businessHomeFormat.ts'
import { homeActivitySummary, homeZoneDate } from './businessHomeModel.ts'
import { HomeSegmented } from './businessHomeSegmented.tsx'

import type { HomePeriod } from './businessHomeModel.ts'
import type { HomeActivityReading } from './homeCalendarTypes.ts'

type View = 'chart' | 'table'

/** The fields of the activity read Home uses; a TanStack query in the app, a plain object in tests. */
export type HomeActivityRead = {
  data?: HomeActivityReading
  isError: boolean
  isPending: boolean
  isFetching?: boolean
  dataUpdatedAt: number
}

/**
 * Conversations active each day, from transcript turns in the member's time
 * zone. It measures activity, never finished work, and days are never summed.
 */
export function HomeActivity({
  activity,
  period,
  now,
  onDetail,
  onSources,
  workspaceWide = false,
}: {
  activity: HomeActivityRead
  period: HomePeriod
  now: number
  onDetail: (date?: string) => void
  onSources: () => void
  /** A Bot is picked above, but this read counts the whole workspace, so it says so. */
  workspaceWide?: boolean
}) {
  const [view, setView] = useState<View>('chart')
  const failed = activity.isError
  // A read for the other range is never shown under this one.
  const reading = failed || activity.data?.range !== period ? undefined : activity.data
  const days = reading?.days ?? []
  const summary = homeActivitySummary(days)
  // Days are bucketed in the read's time zone, so today is that zone's date, not the device's.
  const today = reading ? homeZoneDate(now, reading.timeZone) : null
  const range =
    summary && reading
      ? t('{start} – {end} · {timeZone}', {
          start: homeXLabel(summary.first),
          end: homeXLabel(summary.latest.date),
          timeZone: reading.timeZone,
        })
      : null
  const dayLabel = (date: string) => (date === today ? t('Today') : homeXLabel(date))
  const checkedAt = activity.data?.checkedAt
  const status = failed
    ? checkedAt
      ? `${t('Refresh failed')} · ${t('Last success')} ${homeTime(checkedAt, true)}`
      : t('Refresh failed')
    : activity.isFetching && reading
      ? t('Refreshing…')
      : checkedAt
        ? `${t('Checked')} ${homeTime(checkedAt)}`
        : '—'

  return (
    <HomeCard
      title={t('Activity')}
      labelledBy="business-home-activity"
      badge={workspaceWide && t('Workspace-wide')}
      subtitle={
        <>
          {t('Conversations active each day')}
          {range && <span className="business-home-range">{range}</span>}
        </>
      }
      className="business-home-card-hero"
      controls={
        summary ? (
          <HomeSegmented
            size="sm"
            label={t('Activity view')}
            value={view}
            options={[
              { value: 'chart', label: t('Chart') },
              { value: 'table', label: t('Table') },
            ]}
            onChange={setView}
          />
        ) : null
      }
      action={() => onDetail()}
      actionLabel={t('View activity values')}
      footer={
        <>
          <span>
            {reading?.capped
              ? t('Partial execution history')
              : period === '7d'
                ? t('Last 7 days')
                : t('Last 30 days')}
          </span>
          <span role={failed ? 'status' : undefined}>{status}</span>
        </>
      }
    >
      {failed ? (
        <HomeEmpty compact action={onSources} label={t('View sources')}>
          {t('Execution history could not refresh.')}
        </HomeEmpty>
      ) : !reading ? (
        <div className="business-home-chart-pending" aria-busy="true">
          <p role="status">{t('Loading…')}</p>
        </div>
      ) : !summary ? (
        <HomeEmpty compact>{t('No execution history in this period.')}</HomeEmpty>
      ) : (
        <>
          <div className="business-home-view" key={view}>
            {view === 'table' ? (
              <div className="business-home-table">
                <table>
                  <caption className="sr-only">{t('Active conversations by day')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('Date')}</th>
                      <th scope="col">{t('Active conversations')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...days].reverse().map((day) => (
                      <tr key={day.date}>
                        <th scope="row">{homeXLabel(day.date, true)}</th>
                        <td>{homeExact(day.active)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="business-home-table-note">
                  {t(
                    'Each day counts the conversations active on that day. A conversation active on several days is counted on each of them, so these numbers do not add up to a total for the period.',
                  )}
                </p>
              </div>
            ) : summary.allZero ? (
              <div className="business-home-zero" role="status">
                <p>
                  {t('No recorded activity from {start} to {end}.', {
                    start: homeXLabel(summary.first),
                    end: homeXLabel(summary.latest.date),
                  })}{' '}
                  {t('The table still lists every day.')}
                </p>
                <span>
                  <button type="button" onClick={() => setView('table')}>
                    {t('Table view')}
                  </button>
                  <button type="button" onClick={onSources}>
                    {t('View sources')} <ArrowUpRight size={12} />
                  </button>
                </span>
              </div>
            ) : (
              <HomeChart
                label={t('Conversations active each day')}
                type="area"
                xKey="date"
                series={[{ key: 'active', label: t('Active conversations') }]}
                data={days}
                hero
                integer
                today={today ?? undefined}
                onActivate={(index) => onDetail(days[index]?.date)}
              />
            )}
          </div>
          {/* Observed facts, kept quiet beneath the series they describe; days are never summed. */}
          <dl className="business-home-stats">
            <div>
              <dt>{t('Latest day')}</dt>
              <dd>
                <strong>{homeExact(summary.latest.active)}</strong>
                <small>{dayLabel(summary.latest.date)}</small>
              </dd>
            </div>
            <div>
              <dt>{t('Busiest day')}</dt>
              <dd>
                <strong>{summary.busiest ? homeExact(summary.busiest.active) : '—'}</strong>
                {summary.busiest && <small>{dayLabel(summary.busiest.date)}</small>}
              </dd>
            </div>
            <div>
              <dt>{t('Days with activity')}</dt>
              <dd>
                <strong>
                  {t('{count} of {total}', {
                    count: String(summary.activeDays),
                    total: String(summary.days),
                  })}
                </strong>
              </dd>
            </div>
          </dl>
        </>
      )}
    </HomeCard>
  )
}
