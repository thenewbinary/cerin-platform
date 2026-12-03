import { useCallback, useRef, useState } from 'react'

import { isRouteMissing } from '../../api/errors.ts'
import { api } from '../../api.ts'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'

import { createCerinDashboard } from './helpers.ts'
import { writesTeam } from './visibility.ts'

import type { TeamRole } from '../../types'
import type {
  DashboardViewRange,
  CerinDashboard,
  CerinDashboardDetail,
  OpenAgentChat,
} from '../schema'
import type { Dispatch, SetStateAction } from 'react'

type Args = {
  teamId: string
  viewRange?: DashboardViewRange
  selectedId: string | null
  dashboards: CerinDashboard[]
  setDashboards: Dispatch<SetStateAction<CerinDashboard[]>>
  detail: CerinDashboardDetail | null
  selectedDashboard: CerinDashboard | null
  loadDetail: (id: string, opts?: { silent?: boolean }) => Promise<void>
  onDashboardOpened?: (
    d: { dashboardId: string; dashboardName: string; viewRange?: DashboardViewRange } | null,
  ) => void
  onOpenAgentChat: OpenAgentChat
  /** Shares a template page with the team when the role may write team dashboards. */
  role: TeamRole | undefined
  setDashboardToDelete: Dispatch<SetStateAction<CerinDashboard | null>>
  setCustomRange: Dispatch<SetStateAction<{ periodStart: string; periodEnd: string } | null>>
}

export function useDashboardActions({
  teamId,
  viewRange,
  selectedId,
  dashboards,
  setDashboards,
  detail,
  selectedDashboard,
  loadDetail,
  onDashboardOpened,
  onOpenAgentChat,
  role,
  setDashboardToDelete,
  setCustomRange,
}: Args) {
  const [refreshing, setRefreshing] = useState(false)
  const [creating, setCreating] = useState(false)
  // Ref guard as well as state: the toolbar CTA reads `disabled` a render late,
  // so a double click must be rejected synchronously.
  const creatingRef = useRef(false)

  const openPanelAssistant = useCallback(() => {
    if (!selectedId) return
    const dashboardName =
      selectedDashboard?.name ?? detail?.dashboard.name ?? 'the current dashboard'

    onOpenAgentChat(
      `Add exactly one panel to "${dashboardName}". Its immutable dashboard ID is "${selectedId}". Ask what metric or question to chart if it is not specified.`,
      { send: false },
    )
  }, [selectedId, selectedDashboard?.name, detail?.dashboard.name, onOpenAgentChat])

  const createDashboard = useCallback(async () => {
    if (creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    try {
      const created = await createCerinDashboard(teamId, dashboards.length > 0)

      setDashboards((prev) => [created, ...prev])
      onDashboardOpened?.({ dashboardId: created.id, dashboardName: created.name })
    } catch (err) {
      toast.apiError(t('Could not create dashboard'), err)
    } finally {
      creatingRef.current = false
      setCreating(false)
    }
  }, [teamId, dashboards.length, onDashboardOpened, setDashboards])

  const [creatingTemplate, setCreatingTemplate] = useState(false)
  const creatingTemplateRef = useRef(false)

  const createSocialCommandCenter = useCallback(async () => {
    if (creatingTemplateRef.current) return
    creatingTemplateRef.current = true
    setCreatingTemplate(true)
    try {
      const { dashboard } = await api.dashboardsCreateSocialCommandCenter(teamId, {
        visibility: writesTeam(role) ? 'team' : 'personal',
      })

      setDashboards((prev) => [dashboard, ...prev])
      onDashboardOpened?.({ dashboardId: dashboard.id, dashboardName: dashboard.name })
    } catch (err) {
      // A server older than this client has no template route, and its 404
      // would otherwise read as an unexplained failure.
      if (isRouteMissing(err)) {
        toast.error(
          t('Social Command Center is not available yet'),
          t('Update your Cerin server to enable Social Command Center.'),
        )
      } else {
        toast.apiError(t('Could not create the Social Command Center'), err)
      }
    } finally {
      creatingTemplateRef.current = false
      setCreatingTemplate(false)
    }
  }, [teamId, role, onDashboardOpened, setDashboards])

  const deleteDashboard = useCallback(
    async (dashboard: CerinDashboard) => {
      try {
        await api.dashboardsDelete(teamId, dashboard.id)
        setDashboards((prev) => prev.filter((d) => d.id !== dashboard.id))
        if (selectedId === dashboard.id) onDashboardOpened?.(null)
        setDashboardToDelete(null)
      } catch (err) {
        toast.apiError(t('Could not delete dashboard'), err)
        throw err
      }
    },
    [teamId, selectedId, onDashboardOpened, setDashboards, setDashboardToDelete],
  )

  // Refresh always forces a fresh provider fetch. Changing dates can reuse
  // matching snapshots.
  const refreshAll = useCallback(
    async (force: boolean) => {
      if (!selectedId) return
      setRefreshing(true)
      try {
        await api.dashboardsRefresh(teamId, selectedId, force, viewRange)
        await loadDetail(selectedId)
      } catch (err) {
        toast.apiError(t('Refresh failed'), err)
      } finally {
        setRefreshing(false)
      }
    },
    [teamId, selectedId, loadDetail, viewRange],
  )

  const applyDate = useCallback(
    (patch: DashboardViewRange) => {
      if (!selectedId) return
      setCustomRange(null)
      onDashboardOpened?.({
        dashboardId: selectedId,
        dashboardName: selectedDashboard?.name ?? detail?.dashboard.name ?? 'Dashboard',
        viewRange: patch,
      })
    },
    [
      selectedId,
      selectedDashboard?.name,
      detail?.dashboard.name,
      onDashboardOpened,
      setCustomRange,
    ],
  )

  return {
    refreshing,
    creating,
    creatingTemplate,
    openPanelAssistant,
    createDashboard,
    createSocialCommandCenter,
    deleteDashboard,
    refreshAll,
    applyDate,
  }
}
