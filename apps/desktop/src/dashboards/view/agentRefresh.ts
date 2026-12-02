import type { DashboardPanel } from '../schema'

/** How long a panel shows "Bot updating…" when its Bot never reports back. */
export const PENDING_TIMEOUT_MS = 90_000
/** How often an open Custom Page checks for new Bot reports. */
export const AGENT_POLL_MS = 8_000
/** The faster check while someone waits on a Bot they just asked. */
export const PENDING_POLL_MS = 3_000

/** A panel whose Bot was asked to update: when, and the snapshot it showed then. */
export type PendingAgentPanel = { since: number; requestedAt: string | null }

function hasAdvanced(panel: DashboardPanel, before: string | null): boolean {
  const now = panel.currentSnapshot?.requestedAt ?? null

  if (!now) return false
  if (!before) return true

  return Date.parse(now) > Date.parse(before)
}

/**
 * Drops the panels whose Bot has reported since it was asked, that are gone,
 * or that waited past the timeout. Returns the same map when nothing changed,
 * so a state setter can bail out.
 */
export function prunePending(
  pending: ReadonlyMap<string, PendingAgentPanel>,
  panels: readonly DashboardPanel[],
  now: number,
): ReadonlyMap<string, PendingAgentPanel> {
  if (pending.size === 0) return pending
  const byId = new Map(panels.map((p) => [p.id, p]))
  const next = new Map(pending)

  for (const [id, entry] of pending) {
    const panel = byId.get(id)

    if (!panel || now - entry.since >= PENDING_TIMEOUT_MS || hasAdvanced(panel, entry.requestedAt))
      next.delete(id)
  }

  return next.size === pending.size ? pending : next
}

/** The poll interval for an open dashboard, or null when no panel is a Bot's to fill. */
export function agentPollInterval(
  panels: readonly DashboardPanel[],
  pendingCount: number,
): number | null {
  if (!panels.some((p) => p.sourceMode === 'agent')) return null

  return pendingCount > 0 ? PENDING_POLL_MS : AGENT_POLL_MS
}
