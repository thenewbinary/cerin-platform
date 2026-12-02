import { Sparkles } from 'lucide-react'

import { Button } from '../components/ui/button'
import { t } from '../i18n'

import { provenanceLine, sourceLinks } from './agentPanel'
import { ExternalLink } from './outputs/Pill'

import type { DashboardPanelSnapshot } from './schema'

/** Who reported and when, then the sites the Bot cited, each one a link out. */
export function ProvenanceFooter({ snapshot }: { snapshot: DashboardPanelSnapshot }) {
  const links = sourceLinks(snapshot)

  return (
    <div className="flex items-center gap-1.5 border-t border-line-control/60 px-3 py-1.5 text-[11px] tabular-nums text-tertiary">
      <Sparkles className="h-3 w-3 shrink-0" />
      <span className="shrink-0" title={snapshot.provenance?.note ?? undefined}>
        {provenanceLine(snapshot)}
      </span>
      {links.length > 0 && (
        <ul className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          {links.map((link) => (
            <li key={link.href} className="flex items-center gap-2 before:content-['·']">
              <ExternalLink
                href={link.href}
                className="text-secondary underline-offset-2 transition-colors hover:text-main hover:underline"
              >
                <span title={link.href}>{link.label}</span>
              </ExternalLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function AgentPanelEmpty({ onAskUpdate }: { onAskUpdate?: () => void }) {
  return (
    <div className="flex h-40 flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="text-[12.5px] text-tertiary">{t("Waiting for your Bot's first report")}</div>
      {onAskUpdate && (
        <Button size="sm" variant="secondary" type="button" onClick={onAskUpdate}>
          <Sparkles className="h-3.5 w-3.5" /> {t('Ask Bot to update')}
        </Button>
      )}
    </div>
  )
}
