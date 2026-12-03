import { Loader2, Plus } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { agentUpdatePrompt, panelActionPrompt } from '../agentPanel'
import { PanelCard } from '../PanelCard'
import { SocialStudioView } from '../studio/SocialStudioView'
import { isSocialStudioDashboard } from '../studio/studioModel'

import type { CerinDashboardDetail, DashboardPanel, OpenAgentChat } from '../schema'
import type { Dispatch, RefObject, SetStateAction } from 'react'

type Props = {
  detail: CerinDashboardDetail | null
  detailError: boolean
  loading: boolean
  selectedId: string
  panels: DashboardPanel[]
  busyPanels: Set<string>
  /** Agent panels whose Bot was just asked to update and has not reported yet. */
  pendingAgentPanels: Set<string>
  onAskBotUpdate: (panel: DashboardPanel) => void
  refreshing: boolean
  editingLayout: boolean
  dragFromRef: RefObject<number | null>
  onOpenAgentChat: OpenAgentChat
  openPanelAssistant: () => void
  onDashboardOpened?: (d: { dashboardId: string; dashboardName: string } | null) => void
  loadDetail: (id: string, opts?: { silent?: boolean }) => Promise<void>
  onExecutePanel: (panel: DashboardPanel) => void
  onDrop: (to: number) => void
  movePanel: (from: number, offset: -1 | 1) => void
  setEditor: Dispatch<SetStateAction<{ panel: DashboardPanel | null } | null>>
  setPanelToDelete: Dispatch<SetStateAction<DashboardPanel | null>>
  setAlertPanel: Dispatch<SetStateAction<DashboardPanel | null>>
}

export function DashboardCanvas({
  detail,
  detailError,
  loading,
  selectedId,
  panels,
  busyPanels,
  pendingAgentPanels,
  onAskBotUpdate,
  refreshing,
  editingLayout,
  dragFromRef,
  onOpenAgentChat,
  openPanelAssistant,
  onDashboardOpened,
  loadDetail,
  onExecutePanel,
  onDrop,
  movePanel,
  setEditor,
  setPanelToDelete,
  setAlertPanel,
}: Props) {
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
          {/* Masonry via CSS columns: each column stacks its cards to content
              height, so a short scalar tile never leaves a row-height gap
              under itself the way a grid row (sized by its tallest card)
              does. */}
          <div className="columns-1 gap-3 @2xl:columns-2">
            {panels.map((panel, i) => (
              <div
                key={panel.id}
                id={`dashboard-panel-${panel.id}`}
                // A full-width panel (a Custom Page's calendar or brief) spans both columns.
                className={`mb-3 break-inside-avoid ${panel.span === 'full' ? '[column-span:all]' : ''}`}
                onDragOver={
                  editingLayout
                    ? (e) => {
                        e.preventDefault()
                      }
                    : undefined
                }
                onDrop={editingLayout ? () => onDrop(i) : undefined}
              >
                <PanelCard
                  panel={panel}
                  teamId={detail.dashboard.teamId}
                  viewTimeRange={detail.viewTimeRange ?? detail.dashboard.timeRange}
                  loading={refreshing || busyPanels.has(panel.id)}
                  botUpdating={pendingAgentPanels.has(panel.id)}
                  onExecute={onExecutePanel}
                  onEdit={(p) => setEditor({ panel: p })}
                  onDelete={setPanelToDelete}
                  onConfigureAlert={setAlertPanel}
                  onAskAgent={(p) =>
                    onOpenAgentChat(
                      `About the panel "${p.title}" (panel ID "${p.id}") on dashboard ID "${selectedId}": `,
                      { send: false },
                    )
                  }
                  onAskBotUpdate={(p) => {
                    onAskBotUpdate(p)
                    onOpenAgentChat(agentUpdatePrompt(p, selectedId))
                  }}
                  onPanelAction={(p, prompt, options) =>
                    onOpenAgentChat(panelActionPrompt(p, selectedId, prompt), options)
                  }
                  dragHandleProps={
                    editingLayout
                      ? {
                          draggable: true,
                          onDragStart: () => {
                            dragFromRef.current = i
                          },
                          onKeyDown: (event) => {
                            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                            event.preventDefault()
                            movePanel(i, event.key === 'ArrowUp' ? -1 : 1)
                          },
                          'aria-label': t('Move {title}; use the up and down arrow keys', {
                            title: panel.title,
                          }),
                          onDragEnd: () => {
                            dragFromRef.current = null
                          },
                        }
                      : undefined
                  }
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
