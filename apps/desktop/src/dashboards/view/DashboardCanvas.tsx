import { Loader2, Plus } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { agentUpdatePrompt } from '../agentPanel'
import { SocialStudioView } from '../studio/SocialStudioView'
import { isSocialStudioDashboard } from '../studio/studioModel'

import { PanelGrid } from './PanelGrid'

import type { PanelGridProps } from './PanelGrid'
import type { CerinDashboardDetail } from '../schema'

type Props = Omit<PanelGridProps, 'detail'> & {
  detail: CerinDashboardDetail | null
  detailError: boolean
  loading: boolean
  openPanelAssistant: () => void
  onDashboardOpened?: (d: { dashboardId: string; dashboardName: string } | null) => void
  loadDetail: (id: string, opts?: { silent?: boolean }) => Promise<void>
}

export function DashboardCanvas({
  detail,
  detailError,
  loading,
  openPanelAssistant,
  onDashboardOpened,
  loadDetail,
  ...gridProps
}: Props) {
  const { selectedId, panels, editingLayout, onAskBotUpdate, onOpenAgentChat } = gridProps

  if (detail && !editingLayout && isSocialStudioDashboard(panels))
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <SocialStudioView
          key={selectedId}
          panels={panels}
          dashboardId={selectedId}
          teamId={detail.dashboard.teamId}
          onRefreshDashboard={() => loadDetail(selectedId, { silent: true })}
          onOpenAgentChat={onOpenAgentChat}
          onAskBotUpdate={(p) => {
            onAskBotUpdate(p)
            onOpenAgentChat(agentUpdatePrompt(p, selectedId))
          }}
          renderExtraPanels={(extras) => (
            <PanelGrid {...gridProps} detail={detail} panels={extras} />
          )}
        />
      </div>
    )

  return (
    <div className="@container flex-1 overflow-auto p-4">
      {!detail ? (
        detailError ? (
          <div className="flex h-40 flex-col items-center justify-center gap-3 text-[13px] text-tertiary">
            <span>{t('Could not load this dashboard.')}</span>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-md border border-line-control px-2.5 py-1.5 hover:bg-state-hover hover:text-main"
                onClick={() => onDashboardOpened?.(null)}
              >
                {t('Back to dashboards')}
              </button>
              <Button
                size="sm"
                type="button"
                onClick={() => {
                  if (selectedId) void loadDetail(selectedId)
                }}
              >
                {t('Retry')}
              </Button>
            </div>
          </div>
        ) : loading ? (
          <div className="flex h-40 items-center justify-center gap-2 text-[13px] text-tertiary">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('Loading…')}
          </div>
        ) : null
      ) : panels.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
          <div className="text-[14px] text-tertiary">{t('This dashboard is empty.')}</div>
          {/* Wraps instead of scrolling the panel beside a chat sideways. */}
          <Button
            size="sm"
            type="button"
            className="!h-auto min-h-8 max-w-full py-1.5 !whitespace-normal"
            onClick={openPanelAssistant}
          >
            <Plus className="h-4 w-4" /> {t('Add your first panel')}
          </Button>
        </div>
      ) : (
        <>
          {detail.dashboard.description && (
            <p className="mb-4 max-w-3xl text-[13px] leading-relaxed text-secondary">
              {detail.dashboard.description}
            </p>
          )}
          <PanelGrid {...gridProps} detail={detail} panels={panels} />
        </>
      )}
    </div>
  )
}
