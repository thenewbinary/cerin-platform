import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { agentPollInterval, prunePending } from './agentRefresh'

import type { CerinDashboardDetail, DashboardPanel } from '../schema'
import type { PendingAgentPanel } from './agentRefresh'

type Args = {
  detail: CerinDashboardDetail | null
  selectedId: string | null
  refreshKey: number
  loadDetail: (id: string, opts?: { silent?: boolean }) => Promise<void>
}

const isVisible = () => document.visibilityState === 'visible'

/**
 * Keeps the open dashboard current without a spinner. A refresh from outside
 * (a Bot finished a turn, a page was created) re-reads it, and since a Bot
 * reports to a Custom Page on its own time, a page with a Bot-filled panel
 * also checks for new reports while the window is in view, faster while
 * someone waits on a Bot they just asked.
 */
export function useDetailRefresh({ detail, selectedId, refreshKey, loadDetail }: Args) {
  const [pending, setPending] = useState<ReadonlyMap<string, PendingAgentPanel>>(new Map())
  const [now, setNow] = useState(Date.now)
  const [visible, setVisible] = useState(isVisible)
  const panels = detail?.panels
  // A new report, a deleted panel, another dashboard or the timeout ends the wait.
  const waiting = useMemo(() => prunePending(pending, panels ?? [], now), [pending, panels, now])
  const interval = panels ? agentPollInterval(panels, waiting.size) : null

  const lastRefreshKey = useRef(refreshKey)

  useEffect(() => {
    if (lastRefreshKey.current === refreshKey) return
    lastRefreshKey.current = refreshKey
    if (selectedId) void loadDetail(selectedId, { silent: true })
  }, [refreshKey, selectedId, loadDetail])

  useEffect(() => {
    const onChange = () => setVisible(isVisible())

    document.addEventListener('visibilitychange', onChange)

    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])

  useEffect(() => {
    if (!selectedId || interval === null || !visible) return
    const timer = setInterval(() => {
      const t = Date.now()

      setNow(t)
      setPending((p) => prunePending(p, panels ?? [], t))
      void loadDetail(selectedId, { silent: true })
    }, interval)

    return () => clearInterval(timer)
  }, [selectedId, interval, visible, panels, loadDetail])

  const markAgentPanelPending = useCallback((panel: DashboardPanel) => {
    setPending((p) =>
      new Map(p).set(panel.id, {
        since: Date.now(),
        requestedAt: panel.currentSnapshot?.requestedAt ?? null,
      }),
    )
  }, [])

  const pendingAgentPanels = useMemo(() => new Set(waiting.keys()), [waiting])

  return { pendingAgentPanels, markAgentPanelPending }
}
