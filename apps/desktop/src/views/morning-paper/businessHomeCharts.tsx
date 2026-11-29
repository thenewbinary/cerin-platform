import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { HomePanel, HomeValue } from './businessHomeCards.tsx'
import { homeBusinessPanels } from './businessHomeModel.ts'

import type { HomePeriod } from './businessHomeModel.ts'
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
          <ChartNoAxesCombined aria-hidden size={16} strokeWidth={1.5} />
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
