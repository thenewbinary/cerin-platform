import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { HomeCard, HomeEmpty, HomePanel, HomeValue } from './businessHomeCards.tsx'
import { HomeChart } from './businessHomeChart.tsx'
import { homeTime } from './businessHomeFormat.ts'
import { homeBusinessPanels } from './businessHomeModel.ts'

import type { HomePeriod } from './businessHomeModel.ts'
import type { HomeActivityReading } from './homeCalendarTypes.ts'
import type { useBusinessHome } from './useBusinessHome.ts'
import type { DashboardViewRange } from '../../dashboards/schema.ts'

type Feed = ReturnType<typeof useBusinessHome>
type OpenDashboard = (id?: string, name?: string, range?: DashboardViewRange) => void

const CHARTS = 4
const VALUES = 6

/** Business charts lead Home. With none configured, a short line says so and where to add one. */
export function HomeBusiness({
  feed,
  period,
  now,
  onOpenDashboard,
  onOpenConnectors,
}: {
  feed: Feed
  period: HomePeriod
  now: number
  onOpenDashboard: OpenDashboard
  onOpenConnectors: () => void
}) {
  const range = { preset: period === '7d' ? ('last7' as const) : ('last30' as const) }
  const { charts, values, unreadable } = homeBusinessPanels(feed.details, now)
  const loading =
    feed.dashboards.isPending || feed.details.some(({ read }) => read.isPending && !read.data)
  const open = (dashboard: { id: string; name: string }) => () =>
    onOpenDashboard(dashboard.id, dashboard.name, range)
  const hidden = charts.length - CHARTS

  return (
    <section className="business-home-business" aria-label={t('Business trends')}>
      {feed.dashboards.isError && (
        <p role="status" className="business-home-banner">
          {t('Business dashboards could not refresh.')}
          <button type="button" onClick={() => onOpenDashboard()}>
            {t('Open dashboards')} <ArrowUpRight size={12} />
          </button>
        </p>
      )}
      {unreadable.map((dashboard) => (
        <p role="status" className="business-home-banner" key={dashboard.id}>
          {t('{name} could not load.', { name: dashboard.name })}
          <button type="button" onClick={open(dashboard)}>
            {t('Open dashboard')} <ArrowUpRight size={12} />
          </button>
        </p>
      ))}
      {charts.length > 0 && (
        <div className="business-home-charts">
          {charts.slice(0, CHARTS).map((item) => (
            <HomePanel key={item.panel.id} item={item} onOpen={open(item.dashboard)} />
          ))}
        </div>
      )}
      {values.length > 0 && (
        <div className="business-home-values">
          {values.slice(0, VALUES).map((item) => (
            <HomeValue key={item.panel.id} item={item} onOpen={open(item.dashboard)} />
          ))}
        </div>
      )}
      {(hidden > 0 || values.length > VALUES) && (
        <button
          type="button"
          className="business-home-text-button"
          onClick={() => onOpenDashboard()}
        >
          {t('All dashboards')} <ArrowUpRight size={12} />
        </button>
      )}
      {charts.length === 0 && values.length === 0 && unreadable.length === 0 && (
        <div className="business-home-setup">
          <ChartNoAxesCombined aria-hidden size={20} strokeWidth={1.3} />
          <div>
            <h2>{t('Business trends')}</h2>
            <p>
              {loading
                ? t('Loading your business charts…')
                : feed.dashboards.isError
                  ? t('Business charts could not load. Check source access.')
                  : t('Add a dashboard from your connected sources. Your charts will appear here.')}
            </p>
          </div>
          {!loading && (
            <span className="business-home-setup-actions">
              <button type="button" onClick={() => onOpenDashboard()}>
                {t('Open dashboards')} <ArrowUpRight size={12} />
              </button>
              <button type="button" onClick={onOpenConnectors}>
                {t('Connectors')} <ArrowUpRight size={12} />
              </button>
            </span>
          )}
        </div>
      )}
    </section>
  )
}

/** Conversations active each day: activity, never a count of finished work. */
export function HomeActivity({
  feed,
  activeDays,
  period,
  onDetail,
}: {
  feed: Feed
  activeDays: HomeActivityReading['days']
  period: HomePeriod
  onDetail: (date?: string) => void
}) {
  const checkedAt = feed.activity.data?.checkedAt

  return (
    <HomeCard
      title={t('Activity')}
      subtitle={t('Conversations active each day')}
      action={() => onDetail()}
      actionLabel={t('View activity values')}
      className="business-home-card-compact"
      footer={
        <>
          <span>
            {feed.activity.data?.capped
              ? t('Partial execution history')
              : period === '7d'
                ? t('Last 7 days')
                : t('Last 30 days')}
          </span>
          <span>
            {feed.activity.isError
              ? t('Refresh failed')
              : checkedAt
                ? `${t('Checked')} ${homeTime(checkedAt)}`
                : '—'}
          </span>
        </>
      }
    >
      {activeDays.length ? (
        <HomeChart
          label={t('Conversations active each day')}
          type="bar"
          xKey="date"
          series={[{ key: 'active', label: t('Active conversations') }]}
          data={activeDays}
          compact
          onActivate={(index) => onDetail(activeDays[index]?.date)}
        />
      ) : (
        <HomeEmpty compact>
          {feed.activity.isError
            ? t('Execution history could not refresh.')
            : feed.activity.isPending
              ? t('Loading…')
              : t('No execution history in this period.')}
        </HomeEmpty>
      )}
    </HomeCard>
  )
}
