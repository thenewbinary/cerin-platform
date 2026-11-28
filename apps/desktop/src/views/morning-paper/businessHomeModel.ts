import { attentionInputRequests } from '../../lib/agentInputRequests.ts'
import { runtimeBackgroundRunning, runtimeTurnActive } from '../../lib/runtimeExecution.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { DashboardPanel, DashboardPanelSnapshot } from '../../dashboards/schema.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

export type HomePeriod = '7d' | '30d'
export type HomeWorkState = 'running' | 'waiting' | 'attention' | 'recent' | 'idle'

/** A quiet runtime is not proof that a task succeeded. */
export function homeWorkState(row: AgentConversation, live?: RuntimeExecution): HomeWorkState {
  const runtime = live ?? row.runtimeState

  if (attentionInputRequests(row).length) return 'waiting'
  if (row.activeRun || runtimeTurnActive(runtime) || runtimeBackgroundRunning(runtime))
    return 'running'
  if (
    runtime &&
    (['disconnected', 'interrupted', 'unknown', 'unsupported'].includes(runtime.state) ||
      ['failed', 'resume_failed', 'resume_disconnected', 'stopped'].includes(runtime.phase ?? ''))
  )
    return 'attention'
  if ((row.activitySeq ?? 0) > 0 && runtime && ['idle', 'dormant'].includes(runtime.state))
    return 'recent'

  return 'idle'
}

export function nextHomeTriggers(triggers: readonly AgentTrigger[], now: number) {
  return triggers
    .filter(
      (trigger) =>
        trigger.enabled &&
        trigger.triggerType === 'cron' &&
        trigger.executionAuthorizationStatus !== 'invalid' &&
        (!trigger.expiresAt || Date.parse(trigger.expiresAt) > now) &&
        trigger.nextRunAt &&
        Number.isFinite(Date.parse(trigger.nextRunAt)) &&
        Date.parse(trigger.nextRunAt) >= now,
    )
    .sort((a, b) => Date.parse(a.nextRunAt!) - Date.parse(b.nextRunAt!))
}

export type HomePanelState = {
  state: 'current' | 'stale' | 'running' | 'failed' | 'empty'
  snapshot: DashboardPanelSnapshot | null
}

/** Never replace a failed refresh with a silently successful-looking cached chart. */
export function homePanelState(panel: DashboardPanel, now: number): HomePanelState {
  const current = panel.currentSnapshot

  if (!current) return { state: 'empty', snapshot: null }
  if (current.status === 'failed') return { state: 'failed', snapshot: null }
  if (current.status === 'running') return { state: 'running', snapshot: null }
  if (!current.output || current.scriptVersion !== panel.scriptVersion)
    return { state: 'empty', snapshot: null }
  const at = Date.parse(current.finishedAt ?? current.executedAt ?? current.requestedAt)

  return {
    state: !Number.isFinite(at) || now - at > 60 * 60_000 ? 'stale' : 'current',
    snapshot: current,
  }
}
