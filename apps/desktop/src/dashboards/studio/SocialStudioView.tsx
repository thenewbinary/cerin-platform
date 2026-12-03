import { Tabs } from '@base-ui/react/tabs'
import { useState } from 'react'

import { isAgentPanel, panelActionPrompt } from '../agentPanel'
import { fixChannelPrompt } from '../outputs/feedActions'

import { BestStrip } from './BestStrip'
import { BriefChannelsSurface } from './BriefChannelsSurface'
import { InboxSurface } from './InboxSurface'
import { KpiTicker } from './KpiTicker'
import { StudioCalendar } from './StudioCalendar'
import {
  channelWarnings,
  defaultSelection,
  entryKey,
  pendingEntries,
  studioData,
  studioTabs,
} from './studioModel'
import { StudioInspector } from './StudioInspector'
import { StudioTopStrip } from './StudioTopStrip'
import { TopVideosSurface } from './TopVideosSurface'

import type { StudioEntry, StudioTab } from './studioModel'
import type { StudioPostBackend } from './StudioPostActions'
import type { DashboardPanel, OpenAgentChat } from '../schema'
import type { ReactNode } from 'react'

type Props = {
  panels: DashboardPanel[]
  dashboardId: string
  onOpenAgentChat: OpenAgentChat
  onAskBotUpdate: (panel: DashboardPanel) => void
  /** Draws the panels the studio has no surface for; without it their titles are listed. */
  renderExtraPanels?: (extras: DashboardPanel[]) => ReactNode
  /** Fixed in tests; otherwise now. */
  today?: Date
} & StudioPostBackend

/**
 * A Custom Page of social panels laid out as one studio: tabs across the top,
 * the content calendar as the stage, and the selected post in an inspector.
 */
export function SocialStudioView({
  panels,
  dashboardId,
  onOpenAgentChat,
  onAskBotUpdate,
  renderExtraPanels,
  today,
  teamId,
  onRefreshDashboard,
}: Props) {
  const data = studioData(panels)
  const tabs = studioTabs(data)
  const [tab, setTab] = useState<StudioTab>(tabs[0]?.tab ?? 'calendar')
  const activeTab = tabs.some((t) => t.tab === tab) ? tab : (tabs[0]?.tab ?? 'calendar')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const all = [...data.calendar, ...data.top, ...data.radar]
  // A post the Bot no longer reports falls back to the default, as does no choice yet.
  const selected = all.find((e) => entryKey(e) === selectedKey) ?? defaultSelection(data) ?? null
  const activeKey = selected ? entryKey(selected) : null
  const pending = pendingEntries(data)
  const panelAct =
    (panel: DashboardPanel): OpenAgentChat =>
    (prompt, options) =>
      onOpenAgentChat(panelActionPrompt(panel, dashboardId, prompt), options)
  const act = (entry: StudioEntry) => panelAct(entry.panel)
  const inspect = (entry: StudioEntry) => {
    setSelectedKey(entryKey(entry))
    setTab('calendar')
  }
  const updatable = data.calendar[0]?.panel ?? panels.find(isAgentPanel)

  return (
    <Tabs.Root
      value={activeTab}
      onValueChange={(value: StudioTab) => setTab(value)}
      className="@container flex min-h-[720px] flex-1 flex-col overflow-hidden bg-surface-sheet"
    >
      <StudioTopStrip
        tabs={tabs}
        syncedAt={data.syncedAt}
        warning={channelWarnings(data)[0] ?? null}
        pendingCount={pending.length}
        onRefresh={updatable ? () => onAskBotUpdate(updatable) : undefined}
        onFixChannel={(item) => {
          if (data.channels) panelAct(data.channels.panel)(fixChannelPrompt(item))
        }}
        onReviewPending={() => inspect(pending[0])}
      />
      <Tabs.Panel value="calendar" className="flex min-h-0 flex-1 flex-col outline-none">
        <KpiTicker data={data} />
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
            <StudioCalendar
              entries={data.calendar}
              selectedKey={activeKey}
              onSelect={(entry) => setSelectedKey(entryKey(entry))}
              onAction={data.calendar[0] ? panelAct(data.calendar[0].panel) : onOpenAgentChat}
              today={today}
            />
            <BestStrip
              entries={data.top}
              selectedKey={activeKey}
              onSelect={(entry) => setSelectedKey(entryKey(entry))}
              onViewAll={() => setTab('top')}
            />
          </div>
          <StudioInspector
            entry={selected}
            onAction={act}
            teamId={teamId}
            onRefreshDashboard={onRefreshDashboard}
          />
        </div>
      </Tabs.Panel>
      <Tabs.Panel value="top" className="flex min-h-0 flex-1 flex-col outline-none">
        <TopVideosSurface top={data.top} radar={data.radar} onAction={act} onInspect={inspect} />
      </Tabs.Panel>
      <Tabs.Panel value="inbox" className="flex min-h-0 flex-1 flex-col outline-none">
        <InboxSurface entries={data.inbox} onAction={act} />
      </Tabs.Panel>
      <Tabs.Panel value="brief" className="flex min-h-0 flex-1 flex-col outline-none">
        <BriefChannelsSurface brief={data.brief} channels={data.channels} onAction={panelAct} />
      </Tabs.Panel>
      <Tabs.Panel
        value="analytics"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5 outline-none"
      >
        {renderExtraPanels ? (
          renderExtraPanels(data.extras)
        ) : (
          <ul className="flex flex-col gap-2 text-[13px] text-secondary">
            {data.extras.map((panel) => (
              <li key={panel.id}>{panel.title}</li>
            ))}
          </ul>
        )}
      </Tabs.Panel>
    </Tabs.Root>
  )
}
