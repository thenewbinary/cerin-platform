import { Sparkles } from 'lucide-react'

import { Button } from '../components/ui/button'
import { t } from '../i18n'

import { provenanceLine } from './agentPanel'

import type { DashboardPanelSnapshot } from './schema'

export function ProvenanceFooter({ snapshot }: { snapshot: DashboardPanelSnapshot }) {
  const provenance = snapshot.provenance
  // The note and the links the Bot cited, on hover; the line itself stays one quiet row.
  const detail = [provenance?.note, ...(provenance?.sourceUrls ?? [])].filter(Boolean).join('\n')

  return (
    <div
      className="flex items-center gap-1.5 border-t border-line-control px-3 py-1.5 text-[11px] tabular-nums text-tertiary"
      title={detail || undefined}
    >
      <Sparkles className="h-3 w-3 shrink-0" />
      <span className="truncate">{provenanceLine(snapshot)}</span>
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
