import {
  AlertTriangle,
  Bell,
  GripVertical,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { memo, useState } from 'react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../components/ui/menu'
import { t } from '../i18n'

import { isAgentPanel, isAlertable } from './agentPanel'
import { AgentPanelEmpty, ProvenanceFooter } from './AgentPanelParts'
import { NoAgentNotice } from './NoAgentNotice'
import { PanelDeleteButton } from './PanelDeleteButton'
import { panelDisplay, panelNotice } from './panelDisplay'
import { PanelOutputView } from './PanelOutputView'
import { ScriptErrorModal } from './ScriptErrorModal'

import type { DashboardPanel, DashboardPanelOutput, CerinDashboard, OpenAgentChat } from './schema'
import type { HTMLAttributes } from 'react'

// Users' saved column widths and sort are stored under this key; changing it resets them.
const tableStorageKey = (panelId: string) => `costPanel.${panelId}`

type Props = {
  panel: DashboardPanel
  /** The dashboard's team, where a Box would be rented. */
  teamId: string
  viewTimeRange?: CerinDashboard['timeRange']
  loading?: boolean
  /** The panel's Bot was asked to update and has not reported yet. */
  botUpdating?: boolean
  onExecute: (panel: DashboardPanel) => void
  onEdit: (panel: DashboardPanel) => void
  onDelete: (panel: DashboardPanel) => void
  onConfigureAlert: (panel: DashboardPanel) => void
  onAskAgent: (panel: DashboardPanel) => void
  /** Asks the panel's Bot to report again; only agent panels offer it. */
  onAskBotUpdate?: (panel: DashboardPanel) => void
  /** A button inside the output (Approve, Remix hook…) sends its request about this panel. */
  onPanelAction?: (panel: DashboardPanel, ...args: Parameters<OpenAgentChat>) => void
  dragHandleProps?: HTMLAttributes<HTMLButtonElement>
}

function outputSubtitle(output: DashboardPanelOutput | null): string | null {
  if (output?.kind === 'chart') return output.description?.trim() || null
  if (output?.kind === 'scalar') return output.sublabel?.trim() || null

  return null
}

function Body({
  panel,
  teamId,
  lastSuccessfulOutput,
  onAskBotUpdate,
  onPanelAction,
}: Pick<Props, 'panel' | 'teamId' | 'onAskBotUpdate' | 'onPanelAction'> & {
  lastSuccessfulOutput: DashboardPanelOutput | null
}) {
  const snap = panel.currentSnapshot
  const onAction: OpenAgentChat | undefined =
    onPanelAction && ((prompt, options) => onPanelAction(panel, prompt, options))

  // An agent panel has no script to run or fail: it shows the Bot's last report, or waits for one.
  if (isAgentPanel(panel)) {
    return lastSuccessfulOutput ? (
      <PanelOutputView
        output={lastSuccessfulOutput}
        storageKey={tableStorageKey(panel.id)}
        onAction={onAction}
      />
    ) : (
      <AgentPanelEmpty onAskUpdate={onAskBotUpdate && (() => onAskBotUpdate(panel))} />
    )
  }

  if (!snap || snap.status === 'running' || snap.status === 'failed') {
    const notice = panelNotice(snap)
    // No agent could run it: someone who may rent a computer from Cerin gets the way to one.
    const stated =
      notice && snap?.error?.kind === 'no_runtime' ? (
        <NoAgentNotice teamId={teamId} message={notice} />
      ) : (
        notice
      )
    const emptyMessage = stated || (snap ? t('No successful data yet.') : t('Not run yet.'))

    return lastSuccessfulOutput ? (
      <>
        {stated && <div className="mb-2 text-[12px] text-status-warning">{stated}</div>}
        <PanelOutputView
          output={lastSuccessfulOutput}
          storageKey={tableStorageKey(panel.id)}
          onAction={onAction}
        />
      </>
    ) : (
      <div className="flex h-40 flex-col items-center justify-center gap-2 px-4 text-center text-[12px] text-tertiary">
        {snap?.status === 'running' ? null : emptyMessage}
      </div>
    )
  }
  if (!snap.output) {
    return (
      <div className="flex h-40 items-center justify-center text-[12px] text-tertiary">
        {t('No output.')}
      </div>
    )
  }

  // Keyed by panel, not by snapshot: a re-run must not reset the widths the
  // user dragged on this panel's columns.
  return (
    <PanelOutputView
      output={snap.output}
      storageKey={tableStorageKey(panel.id)}
      onAction={onAction}
    />
  )
}

export const PanelCard = memo(
  ({
    panel,
    teamId,
    viewTimeRange,
    loading = false,
    botUpdating = false,
    onExecute,
    onEdit,
    onDelete,
    onConfigureAlert,
    onAskAgent,
    onAskBotUpdate,
    onPanelAction,
    dragHandleProps,
  }: Props) => {
    const [errorOpen, setErrorOpen] = useState(false)
    const agent = isAgentPanel(panel)
    const display = panelDisplay(panel, viewTimeRange)
    const lastSuccessful = display.snapshot
    // A Bot's report is not tied to the dashboard's date range.
    const rangeLabel = agent ? null : display.rangeLabel
    const failed = !agent && panel.currentSnapshot?.status === 'failed'
    const subtitle = outputSubtitle(lastSuccessful?.output ?? null)
    const snapshotLoading = loading || panel.currentSnapshot?.status === 'running'
    const hasStaleOutput = Boolean(lastSuccessful?.output)

    return (
      <div className="flex flex-col overflow-hidden rounded-lg border border-line-control bg-state-selected">
        <div className="flex items-center gap-2 border-b border-line-control/60 px-3 py-2">
          {dragHandleProps && (
            <button
              type="button"
              className="cursor-grab text-tertiary hover:text-secondary active:cursor-grabbing"
              aria-label={t('Drag to reorder')}
              {...dragHandleProps}
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-medium text-main">{panel.title}</div>
            {rangeLabel && <div className="text-[11px] text-status-warning">{rangeLabel}</div>}
            {subtitle && <div className="truncate text-[11px] text-tertiary">{subtitle}</div>}
          </div>
          <PanelDeleteButton panel={panel} onDelete={onDelete} />
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  title={t('Panel actions')}
                  aria-label={t('Actions for {title}', { title: panel.title })}
                  className="rounded p-1 text-tertiary outline-none hover:bg-state-hover hover:text-main focus:bg-state-hover focus:text-main"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              }
            />
            <MenuContent align="end">
              <MenuItem
                icon={<Sparkles className="h-3.5 w-3.5" />}
                onClick={() => onAskAgent(panel)}
              >
                {t('Ask in a task')}
              </MenuItem>
              {agent ? (
                onAskBotUpdate && (
                  <MenuItem
                    icon={<RefreshCw className="h-3.5 w-3.5" />}
                    onClick={() => onAskBotUpdate(panel)}
                  >
                    {t('Ask Bot to update')}
                  </MenuItem>
                )
              ) : (
                <MenuItem
                  icon={<RefreshCw className="h-3.5 w-3.5" />}
                  disabled={snapshotLoading}
                  onClick={() => onExecute(panel)}
                >
                  {t('Refresh')}
                </MenuItem>
              )}
              {isAlertable(panel) && (
                <MenuItem
                  icon={<Bell className="h-3.5 w-3.5" />}
                  onClick={() => onConfigureAlert(panel)}
                >
                  {t('Configure alert')}
                </MenuItem>
              )}
              {!agent && (
                <MenuItem icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => onEdit(panel)}>
                  {t('Edit script')}
                </MenuItem>
              )}
              <MenuItem
                destructive
                icon={<Trash2 className="h-3.5 w-3.5" />}
                onClick={() => onDelete(panel)}
              >
                {t('Delete panel')}
              </MenuItem>
            </MenuContent>
          </Menu>
          {failed && (
            <button
              type="button"
              title={t('View error log')}
              aria-label={t('View error log for {title}', { title: panel.title })}
              onClick={() => setErrorOpen(true)}
              className="rounded p-1 text-status-warning outline-none transition-colors hover:bg-status-warning/10 focus-visible:ring-1 focus-visible:ring-line-focus"
            >
              <AlertTriangle className="h-4 w-4" />
            </button>
          )}
          {agent && botUpdating && (
            <span
              role="status"
              className="flex shrink-0 items-center gap-1.5 text-[11px] text-tertiary"
            >
              <span className="size-1.5 animate-pulse rounded-full bg-action-primary" />
              {t('Bot updating…')}
            </span>
          )}
          {snapshotLoading && (
            <div className="h-3 w-3 animate-spin rounded-full border-2 border-line-control border-t-action-primary" />
          )}
        </div>
        <div
          className={`px-3 py-2 transition-opacity duration-200 ${snapshotLoading && hasStaleOutput ? 'opacity-40' : 'opacity-100'}`}
        >
          <Body
            panel={panel}
            teamId={teamId}
            lastSuccessfulOutput={lastSuccessful?.output ?? null}
            onAskBotUpdate={onAskBotUpdate}
            onPanelAction={onPanelAction}
          />
        </div>
        {agent && lastSuccessful?.output && <ProvenanceFooter snapshot={lastSuccessful} />}
        {failed && panel.currentSnapshot && (
          <ScriptErrorModal
            open={errorOpen}
            panel={panel}
            snapshot={panel.currentSnapshot}
            onClose={() => setErrorOpen(false)}
          />
        )}
      </div>
    )
  },
)

PanelCard.displayName = 'PanelCard'
