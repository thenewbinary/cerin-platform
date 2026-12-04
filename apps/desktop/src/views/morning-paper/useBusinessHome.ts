import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../api.ts'
import { queryKeys } from '../../lib/query/keys.ts'

import type { HomePeriod } from './businessHomeModel.ts'

const POLL_MS = 60_000

/** All reads go through the signed-in app's existing authorization boundary. */
export function useBusinessHome(teamId: string, userId: string, period: HomePeriod) {
  const client = useQueryClient()
  const key = (source: string, ...parts: string[]) =>
    queryKeys.businessHome(teamId, userId, source, ...parts)
  const connectors = useQuery({
    queryKey: key('connectors'),
    queryFn: () => api.atlasListTeamConnectors(teamId),
    refetchInterval: POLL_MS,
  })
  const personal = useQuery({
    queryKey: key('personal'),
    queryFn: () => api.atlasListPersonalCredentials(),
    refetchInterval: POLL_MS,
  })
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const activity = useQuery({
    queryKey: key('activity', period, timeZone),
    queryFn: () => api.homeActivity(teamId, period, timeZone),
    refetchInterval: POLL_MS,
  })
  const triggers = useQuery({
    queryKey: key('triggers'),
    queryFn: () => api.agentListTriggers(teamId),
    refetchInterval: POLL_MS,
  })
  const calendar = useQuery({
    queryKey: key('calendar'),
    queryFn: () => api.homeCalendar(teamId),
    refetchInterval: POLL_MS,
    retry: false,
  })
  const monitoring = useQuery({
    queryKey: key('monitoring'),
    queryFn: () => api.atlasGetMonitoringOverview(teamId),
    refetchInterval: POLL_MS,
  })
  const dashboards = useQuery({
    queryKey: key('dashboards'),
    queryFn: () => api.dashboardsList(teamId),
    refetchInterval: POLL_MS,
  })
  const viewRange = { preset: period === '7d' ? ('last7' as const) : ('last30' as const) }
  // A failed inventory refresh keeps the last list so each dashboard's own read stays identifiable.
  const inventory = dashboards.data ?? []
  const panels = useQueries({
    queries: inventory.map((dashboard) => ({
      queryKey: key('panels', dashboard.id, period),
      queryFn: () => api.dashboardsGet(teamId, dashboard.id, viewRange),
      refetchInterval: POLL_MS,
    })),
  })
  const details = inventory.map((dashboard, index) => ({
    dashboard: { id: dashboard.id, name: dashboard.name },
    read: panels[index],
  }))
  const accounts = connectors.isError ? [] : (connectors.data?.hetzner ?? [])
  const servers = useQueries({
    queries: accounts.map((account) => ({
      queryKey: key('hetzner', account.id),
      queryFn: () => api.atlasListHetznerServers(teamId, account.id),
      refetchInterval: POLL_MS,
    })),
  })
  // A removed panel leaves Home at once; its dashboard reads the panels fresh when opened.
  const removePanel = useMutation({
    mutationFn: (target: { dashboardId: string; panelId: string }) =>
      api.dashboardsDeletePanel(teamId, target.dashboardId, target.panelId),
    onSuccess: (_done, target) =>
      Promise.all([
        client.invalidateQueries({ queryKey: key('panels', target.dashboardId) }),
        client.invalidateQueries({ queryKey: key('dashboards') }),
      ]),
  })
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.businessHome(teamId, userId) }),
      client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) }),
      client.invalidateQueries({ queryKey: queryKeys.inbox(teamId) }),
    ])

  return {
    connectors,
    personal,
    activity,
    triggers,
    calendar,
    monitoring,
    dashboards,
    panels,
    details,
    servers,
    accounts,
    refresh,
    removePanel,
  }
}
