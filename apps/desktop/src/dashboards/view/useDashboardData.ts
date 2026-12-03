import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n/index.ts'
import { onDashboardsChanged } from '../dashboardEvents'

import { useDetailRefresh } from './useDetailRefresh'

import type { DashboardViewRange, CerinDashboard, CerinDashboardDetail } from '../schema'

type Args = {
  teamId: string
  viewRange?: DashboardViewRange
  refreshKey: number
  selectedId: string | null
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  onDashboardOpened?: (
    d: { dashboardId: string; dashboardName: string; viewRange?: DashboardViewRange } | null,
  ) => void
  onDashboardsChange?: (dashboards: { id: string; name: string }[]) => void
}

/** Fetches the team's dashboards; only the newest request counted by `seq` applies its result. */
function requestLatestList(
  teamId: string,
  seq: { current: number },
  cancelled: () => boolean,
  apply: (list: CerinDashboard[]) => void,
  settled: () => void,
) {
  const mine = ++seq.current
  const latest = () => !cancelled() && mine === seq.current

  api
    .dashboardsList(teamId)
    .then((list) => latest() && apply(list))
    .catch((err: unknown) => latest() && toast.apiError(t('Could not load dashboards'), err))
    .finally(() => latest() && settled())
}

// Load dashboards for the team — the list page's rows and the breadcrumb
// switcher's options. Loading is only surfaced while the list page shows.
function useDashboardList(
  teamId: string,
  refreshKey: number,
  selectedIdRef: { current: string | null },
  setLoad: (v: boolean) => void,
) {
  const [dashboards, setDashboards] = useState<CerinDashboard[]>([])
  // Gates list reporting until the first load settles, so a stale cache from a
  // previous mount isn't clobbered by the initial empty state.
  const listLoadedRef = useRef(false)
  const listSeq = useRef(0)
  const applyList = useCallback((list: CerinDashboard[]) => {
    listLoadedRef.current = true
    setDashboards(list)
  }, [])

  useEffect(() => {
    let cancelled = false
    const listOwnsLoading = selectedIdRef.current === null

    if (listOwnsLoading) setLoad(true)
    requestLatestList(
      teamId,
      listSeq,
      () => cancelled,
      applyList,
      () => listOwnsLoading && selectedIdRef.current === null && setLoad(false),
    )

    return () => {
      cancelled = true
    }
  }, [teamId, refreshKey, selectedIdRef, setLoad, applyList])

  // A dashboard made elsewhere (Brand Kit quick setup) joins the list quietly, without
  // the loading state, since this view stays mounted behind Settings. Superseding
  // the team load also takes over clearing its loading state.
  useEffect(() => {
    let cancelled = false
    const unsubscribe = onDashboardsChanged(teamId, () =>
      requestLatestList(
        teamId,
        listSeq,
        () => cancelled,
        applyList,
        () => selectedIdRef.current === null && setLoad(false),
      ),
    )

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [teamId, selectedIdRef, setLoad, applyList])

  return { dashboards, setDashboards, listLoadedRef }
}

export function useDashboardData({
  teamId,
  viewRange,
  refreshKey,
  selectedId,
  onCount,
  onLoading,
  onDashboardOpened,
  onDashboardsChange,
}: Args) {
  const [detail, setDetail] = useState<CerinDashboardDetail | null>(null)
  const [detailError, setDetailError] = useState(false)
  const [loading, setLoading] = useState(false)
  const loadSeq = useRef(0)
  // Visible loads in flight; a background poll must not supersede one, or its
  // discarded result would also skip clearing the loading flag.
  const foregroundLoads = useRef(0)
  const viewKey = JSON.stringify([teamId, selectedId, viewRange])
  const viewKeyRef = useRef(viewKey)

  useEffect(() => {
    viewKeyRef.current = viewKey
  }, [viewKey])
  // The open dashboard lives on the workspace tab (breadcrumb + URL own it);
  // null renders the dashboard list page. Async guards compare against this
  // ref, synchronized after each selection change rather than during render.
  const selectedIdRef = useRef<string | null>(selectedId)

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])
  const setLoad = useCallback(
    (v: boolean) => {
      setLoading(v)
      onLoading?.(v)
    },
    [onLoading],
  )

  const { dashboards, setDashboards, listLoadedRef } = useDashboardList(
    teamId,
    refreshKey,
    selectedIdRef,
    setLoad,
  )

  // Refine a deep-linked placeholder name once the list knows the open
  // dashboard. Never closes it — an id the list doesn't know yet (a
  // toolbar-driven create pending its refresh) is left alone.
  useEffect(() => {
    if (!onDashboardOpened || !selectedId) return
    const d = dashboards.find((dashboard) => dashboard.id === selectedId)

    if (d) onDashboardOpened({ dashboardId: d.id, dashboardName: d.name, viewRange })
  }, [dashboards, selectedId, onDashboardOpened, viewRange])

  // Publish the list so the breadcrumb switcher has options without owning any
  // loading of its own.
  useEffect(() => {
    if (!onDashboardsChange || !listLoadedRef.current) return
    onDashboardsChange(dashboards.map((d) => ({ id: d.id, name: d.name })))
  }, [dashboards, onDashboardsChange, listLoadedRef])

  // Load the selected dashboard's detail (dashboard + panels + snapshots).
  // `silent` polls without flipping the global loading state or toasting.
  const loadDetail = useCallback(
    async (id: string, opts?: { silent?: boolean }) => {
      // A stale action must not invalidate, start, or apply a load for a
      // dashboard that is no longer intended to be selected.
      if (selectedIdRef.current !== id || viewKeyRef.current !== viewKey) return
      if (opts?.silent && foregroundLoads.current > 0) return

      // Discard a slow response if a newer load (dashboard switch, date change,
      // poll) started after it, so an earlier request can't clobber fresher data.
      const seq = ++loadSeq.current

      if (!opts?.silent) {
        foregroundLoads.current += 1
        setDetailError(false)
        setLoad(true)
      }
      try {
        let d = await api.dashboardsGet(teamId, id, viewRange)

        if (seq !== loadSeq.current || viewKeyRef.current !== viewKey) return
        if (!opts?.silent && viewRange && d.panels.some((p) => !p.currentSnapshot)) {
          await api.dashboardsRefresh(teamId, id, false, viewRange)
          d = await api.dashboardsGet(teamId, id, viewRange)
        }

        if (
          seq !== loadSeq.current ||
          selectedIdRef.current !== id ||
          viewKeyRef.current !== viewKey
        )
          return
        setDetail(d)
        setDetailError(false)
        onCount?.(d.panels.length)
      } catch (err) {
        if (
          seq === loadSeq.current &&
          selectedIdRef.current === id &&
          viewKeyRef.current === viewKey &&
          !opts?.silent
        ) {
          toast.apiError(t('Could not load dashboard'), err)
          setDetailError(true)
        }
      } finally {
        if (!opts?.silent) foregroundLoads.current -= 1
        if (
          seq === loadSeq.current &&
          selectedIdRef.current === id &&
          viewKeyRef.current === viewKey &&
          !opts?.silent
        )
          setLoad(false)
      }
    },
    [teamId, onCount, setLoad, viewRange, viewKey],
  )

  // Invalidate in-flight loads, then fetch the newly opened dashboard.
  useEffect(() => {
    loadSeq.current += 1
    if (!selectedId) {
      // Back to the list: a cancelled detail load can no longer clear the
      // global loading flag, and the list is already cached.
      if (listLoadedRef.current) setLoad(false)

      return
    }
    // `loadDetail` raises the loading flag before it awaits, so starting it
    // straight from the effect body would cascade a second render inside the
    // same commit. Kick it off once the commit has drained instead.
    let cancelled = false

    queueMicrotask(() => {
      if (!cancelled) {
        setDetail(null)
        void loadDetail(selectedId)
      }
    })

    return () => {
      cancelled = true
    }
  }, [selectedId, loadDetail, setLoad, listLoadedRef])

  const live = useDetailRefresh({ detail, selectedId, refreshKey, loadDetail })

  // Panel scripts run asynchronously on an agent runtime. Poll while any panel is
  // still running.
  useEffect(() => {
    if (!detail || !selectedId) return
    const anyRunning = detail.panels.some((p) => p.currentSnapshot?.status === 'running')

    if (!anyRunning) return
    const timer = setTimeout(() => {
      void loadDetail(selectedId, { silent: true })
    }, 2_500)

    return () => clearTimeout(timer)
  }, [detail, selectedId, loadDetail])

  return {
    dashboards,
    setDashboards,
    detail,
    setDetail,
    detailError,
    setDetailError,
    loading,
    loadDetail,
    ...live,
  }
}
