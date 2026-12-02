import { relativeTimeFromNow } from '../components/agent/panel/textUtils.ts'
import { t } from '../i18n/index.ts'

import type { DashboardPanel, DashboardPanelSnapshot } from './schema'

/** A panel its Bot fills by reporting, rather than one that runs a stored script. */
export function isAgentPanel(panel: DashboardPanel): boolean {
  return panel.sourceMode === 'agent'
}

/** The panel kinds an alert can read a number from (see AlertModalState EXTRACTS). */
export function isAlertable(panel: DashboardPanel): boolean {
  return panel.kind === 'chart' || panel.kind === 'scalar' || panel.kind === 'table'
}

/** What the Bot is asked when someone wants an agent panel brought up to date. */
export function agentUpdatePrompt(panel: DashboardPanel, dashboardId: string): string {
  // Agent prompts stay in English, like the dashboard's other prompts.
  let task = panel.agentPrompt?.trim()

  if (!task) task = `Gather the latest data for "${panel.title}".`

  return `${task}\n\nReport the result to the panel "${panel.title}" (panel ID "${panel.id}") on dashboard ID "${dashboardId}".`
}

function reporter(provenance: DashboardPanelSnapshot['provenance']): string {
  if (provenance?.reportedByBotId) return t('Updated by Bot')
  if (provenance?.reportedByUserId) return t('Updated by a teammate')

  return t('Updated')
}

/** "Updated by Bot · 5 mins ago · 3 sources", from the snapshot's provenance. */
export function provenanceLine(snapshot: DashboardPanelSnapshot): string {
  const provenance = snapshot.provenance
  const parts = [
    reporter(provenance),
    relativeTimeFromNow(snapshot.finishedAt ?? snapshot.createdAt),
  ]
  const sources = provenance?.sourceUrls?.length ?? 0

  if (sources > 0)
    parts.push(sources === 1 ? t('1 source') : t('{n} sources', { n: String(sources) }))

  return parts.join(' · ')
}
