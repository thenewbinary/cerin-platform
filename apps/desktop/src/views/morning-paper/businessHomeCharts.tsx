import { ArrowUpRight } from 'lucide-react'

import { ChartPlot } from '../../components/ChartPlot.tsx'
import { t } from '../../i18n/index.ts'

import { HomeCard, HomeEmpty, HomePanel } from './businessHomeCards.tsx'
import { HomeHealth } from './businessHomeHealth.tsx'
import { homeWorkState } from './businessHomeModel.ts'

import type { HomePeriod } from './businessHomeModel.ts'
import type { HomeActivityReading } from './homeCalendarTypes.ts'
import type { useBusinessHome } from './useBusinessHome.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { useAgentSessions } from '../../components/sidebar/agentSessions.ts'
import type { DashboardViewRange } from '../../dashboards/schema.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

type Props = {
  feed: ReturnType<typeof useBusinessHome>
  sessions: ReturnType<typeof useAgentSessions>
  activeDays: HomeActivityReading['days']
  tasks: AgentConversation[]
  runtimeStates: ReadonlyMap<string, RuntimeExecution>
  period: HomePeriod
  now: number
  onDetail: (detail: 'sources' | 'activity') => void
  onOpenDashboard: (id?: string, name?: string, range?: DashboardViewRange) => void
}
export function HomeCharts({
  feed,
  sessions,
  activeDays,
  tasks,
  runtimeStates,
  period,
  now,
  onDetail,
  onOpenDashboard,
}: Props) {
  const viewRange = { preset: period === '7d' ? ('last7' as const) : ('last30' as const) }
  const chart = {
    title: t('Agent activity'),
    type: 'bar' as const,
    xKey: 'date',
    series: [{ key: 'active', label: t('Active conversations') }],
    data: activeDays,
  }
  const dashboardPanels = feed.panels.flatMap((query) => {
    const data = query.data

    if (!data) return []

    return data.panels
      .filter((panel) => panel.kind !== 'table')
      .map((panel) => ({ panel, dashboard: data.dashboard, failed: query.isError }))
  })
  const groups = [
    { state: 'running', name: t('Working') },
    { state: 'waiting', name: t('Needs input') },
    { state: 'attention', name: t('Needs attention') },
    { state: 'recent', name: t('Replied') },
    { state: 'idle', name: t('Idle') },
  ].map((group) => ({
    ...group,
    count: tasks.filter(
      (row) => homeWorkState(row, runtimeStates.get(row.sessionId)) === group.state,
    ).length,
  }))

  return (
    <div className="business-home-charts">
      {dashboardPanels.length ? (
        dashboardPanels
          .slice(0, 4)
          .map(({ panel, dashboard, failed }) => (
            <HomePanel
              key={panel.id}
              panel={panel}
              dashboardName={dashboard.name}
              failed={failed}
              now={now}
              onOpen={() => onOpenDashboard(dashboard.id, dashboard.name, viewRange)}
            />
          ))
      ) : (
        <HomeCard
          title={t('Business trends')}
          subtitle={t('Cash flow · Revenue · Audience')}
          action={() => onOpenDashboard()}
          actionLabel={t('Open dashboards')}
          footer={
            <button type="button" onClick={() => onOpenDashboard()}>
              {t('Your business dashboards')} <ArrowUpRight size={12} />
            </button>
          }
        >
          <HomeEmpty action={() => onOpenDashboard()} label={t('Set up live charts')}>
            {feed.dashboards.isPending || feed.panels.some((q) => q.isPending)
              ? t('Loading your business charts…')
              : feed.dashboards.isError || feed.panels.some((q) => q.isError)
                ? t('Business charts could not load. Check source access.')
                : t('Add a dashboard from your connected sources. Your charts will appear here.')}
          </HomeEmpty>
        </HomeCard>
      )}
      <HomeCard
        title={t('Agent activity')}
        subtitle={t('Conversations active each day')}
        action={() => onDetail('activity')}
        actionLabel={t('View activity values')}
        footer={
          <>
            <span>
              {feed.activity.data?.capped
                ? t('Partial execution history')
                : t('Cerin execution history')}
            </span>
            <span>
              {feed.activity.isError
                ? t('Refresh failed')
                : period === '7d'
                  ? `${t('Last 7 days')} · ${feed.activity.data?.checkedAt ? new Date(feed.activity.data.checkedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '—'}`
                  : `${t('Last 30 days')} · ${feed.activity.data?.checkedAt ? new Date(feed.activity.data.checkedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '—'}`}
            </span>
          </>
        }
      >
        {activeDays.length ? (
          <div className="business-home-plot">
            <ChartPlot payload={chart} fill />
          </div>
        ) : (
          <HomeEmpty>
            {feed.activity.isError
              ? t('Execution history could not refresh.')
              : feed.activity.isPending
                ? t('Loading…')
                : t('No execution history in this period.')}
          </HomeEmpty>
        )}
      </HomeCard>
      <HomeHealth feed={feed} onSources={() => onDetail('sources')} />
      <HomeCard
        title={t('Task activity')}
        subtitle={t('Current state')}
        footer={
          <>
            <span>{t('Live task status')}</span>
            <span>{sessions.isError ? t('Refresh failed') : t('Now')}</span>
          </>
        }
      >
        {sessions.isPending ? (
          <HomeEmpty>{t('Loading…')}</HomeEmpty>
        ) : tasks.length ? (
          <div className="business-home-workload">
            <div
              className="business-home-stacked"
              role="img"
              aria-label={groups.map((g) => `${g.name}: ${String(g.count)}`).join(', ')}
            >
              {groups
                .filter((g) => g.count > 0)
                .map((g) => (
                  <i
                    key={g.state}
                    data-status={g.state}
                    style={{ flex: g.count }}
                    title={`${g.name}: ${String(g.count)}`}
                  />
                ))}
            </div>
            <div className="business-home-workload-legend">
              {groups.map((g) => (
                <div key={g.state}>
                  <i data-status={g.state} />
                  <span>{g.name}</span>
                  <strong>{g.count}</strong>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <HomeEmpty>
            {sessions.isError
              ? t('Tasks could not load. Try refreshing.')
              : t('Your tasks will appear as work begins.')}
          </HomeEmpty>
        )}
      </HomeCard>
    </div>
  )
}
