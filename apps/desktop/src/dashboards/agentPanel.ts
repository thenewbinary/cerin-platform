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

/** A request from a button inside a panel's output, tied to that panel so the Bot reports back to it. */
export function panelActionPrompt(
  panel: DashboardPanel,
  dashboardId: string,
  request: string,
): string {
  return `${request}\n\nThis comes from the panel "${panel.title}" (panel ID "${panel.id}") on dashboard ID "${dashboardId}". Report any change back to that panel.`
}

function reporter(provenance: DashboardPanelSnapshot['provenance']): string {
  if (provenance?.reportedByBotId) return t('Updated by Bot')
  if (provenance?.reportedByUserId) return t('Updated by a teammate')

  return t('Updated')
}

/** "Updated by Bot · 5 mins ago", from the snapshot's provenance. */
export function provenanceLine(snapshot: DashboardPanelSnapshot): string {
  return [
    reporter(snapshot.provenance),
    relativeTimeFromNow(snapshot.finishedAt ?? snapshot.createdAt),
  ].join(' · ')
}

/**
 * The web pages a Bot cited, each labelled by its site ("x.com"); a second
 * page on the same site is numbered. Anything but an http(s) URL is dropped,
 * since a link opens outside the app.
 */
export function sourceLinks(snapshot: DashboardPanelSnapshot): { href: string; label: string }[] {
  const seen = new Map<string, number>()
  const links: { href: string; label: string }[] = []

  for (const url of new Set(snapshot.provenance?.sourceUrls ?? [])) {
    let host: string

    try {
      const parsed = new URL(url.trim())

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
      host = parsed.hostname.replace(/^www\./, '')
    } catch {
      continue
    }
    const n = (seen.get(host) ?? 0) + 1

    seen.set(host, n)
    links.push({ href: url.trim(), label: n === 1 ? host : `${host} (${String(n)})` })
  }

  return links
}
