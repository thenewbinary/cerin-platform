import clsx from 'clsx'
import { Box, Check, ChevronDown, Laptop, LogIn } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../../i18n'
import { SHARED_COMPUTER_PRIVACY } from '../../../lib/sharedComputerDisclosure'
import { agentProviderLabel, isCerinAi } from '../../../views/settings/agentPresentation'
import { RuntimeUsageBar } from '../../../views/settings/RuntimeUsageBar'
import { SharedComputerLearnMore } from '../../SharedComputerLearnMore'
import { MenuGroup, MenuItem } from '../../ui/menu'

import { AgentFixChip } from './AgentFixChip'
import { agentAskText, agentProblem } from './agentRowFix'
import { adminName } from './agentSignInModel'
import { AgentUpdateBadge } from './AgentUpdateBadge'
import { AgentProviderIcon } from './icons'
import {
  boxAgentName,
  diskMeterHint,
  selectorMetrics,
  sharedBoxOwner,
  showSharedComputerDisclosure,
  signInChoices,
} from './selectorBoxes'
import { SelectorBoxMeters } from './SelectorBoxMeters'

import type { SelectorBox } from './selectorBoxes'
import type { PickerFixes } from './usePickerFixes'
import type { AgentDevice } from '../../../api/device-types'
import type { AgentUpdate } from '../../../hooks/useAgentUpdates'
import type { RuntimeInstance, RuntimeQuota } from '../../../types/runtime'

/** A quiet extra line: whose a teammate's shared computer is. */
function QuietLine({ text }: { text: string | null }) {
  return (
    text && (
      <span title={text} className="block truncate text-[11px] text-tertiary">
        {text}
      </span>
    )
  )
}

/** One agent: picks it, or starts its fix when it cannot take a turn. */
function AgentRow({
  instance,
  selectedId,
  access,
  quotas,
  updates,
  fixes,
  selectDisabled,
  onSelect,
}: {
  instance: RuntimeInstance
  selectedId?: string
  access?: AgentDevice['access']
  quotas?: ReadonlyMap<string, RuntimeQuota>
  updates: ReadonlyMap<string, AgentUpdate>
  fixes: PickerFixes
  selectDisabled?: boolean
  onSelect?: (runtimeId: string, access?: AgentDevice['access']) => void
}) {
  const update = updates.get(instance.id)
  const problem = agentProblem(instance, quotas?.get(instance.id), fixes.viewer)
  const pickable = Boolean(onSelect) && (!problem || problem.pickable)
  const name = boxAgentName(instance)
  const admin = instance.kind === 'managed' && adminName(fixes.viewer.members)
  const askToUpdate = admin && t('Ask {name} to update', { name: admin })
  const provider = agentProviderLabel(instance)

  return (
    <MenuItem
      selected={instance.id === selectedId}
      disabled={Boolean(selectDisabled) || Boolean(instance.deletion)}
      icon={
        <AgentProviderIcon
          provider={instance.provider}
          cerin={isCerinAi(instance)}
          className="h-3.5 w-3.5"
        />
      }
      // A row that cannot take a turn starts its fix instead.
      closeOnClick={pickable}
      onClick={() => {
        if (pickable) onSelect?.(instance.id, access)
        else if (problem?.fix) fixes.run(problem.fix)
      }}
    >
      <span className="flex min-w-0 flex-col py-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={clsx('truncate', problem && !problem.pickable && 'text-secondary')}>
            {name}
          </span>
          {problem
            ? problem.fix && <AgentFixChip fix={problem.fix} fixes={fixes} />
            : update && <AgentUpdateBadge update={update} actionable />}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-tertiary">
          {/* One line: a long name truncates with the rest instead of wrapping mid-name. */}
          <span className="min-w-0 truncate">
            {[
              name !== provider && provider,
              problem?.reason,
              problem?.fix?.kind === 'ask' && agentAskText(problem.fix),
              !problem && update?.state === 'available' && !update.start && askToUpdate,
              instance.deletion && t('Being removed'),
              instance.starting && t('Starting…'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <RuntimeUsageBar quota={quotas?.get(instance.id)} />
        </span>
      </span>
    </MenuItem>
  )
}

/**
 * One computer, inline in the runtime list: a header that is not a choice (its name, whose it is
 * and its load), then its runtimes to pick directly. Its signed-out runtimes fold under a
 * disclosure row; nothing opens to the side, so nothing leaves a narrow window's edge.
 */
export function SelectorBoxMenu({
  group,
  selectedId,
  metricsUnavailable,
  quotas,
  updates,
  fixes,
  selectDisabled,
  onSelect,
}: {
  group: SelectorBox
  selectedId?: string
  metricsUnavailable: boolean
  quotas?: ReadonlyMap<string, RuntimeQuota>
  updates: ReadonlyMap<string, AgentUpdate>
  fixes: PickerFixes
  selectDisabled?: boolean
  /** Absent for a teammate's conversation: the list shows state and fixes, nothing to pick. */
  onSelect?: (runtimeId: string, access?: AgentDevice['access']) => void
}) {
  const [showSignIn, setShowSignIn] = useState(false)
  const current = group.agents.some((agent) => agent.id === selectedId)
  const metrics = metricsUnavailable ? null : selectorMetrics(group.device)
  const BoxIcon = group.device?.box || !group.agents[0]?.local ? Box : Laptop
  const sharedBy = sharedBoxOwner(group, fixes.viewer.members)
  const diskHint = diskMeterHint(group, fixes.viewer.members)
  const { listed, signIn } = signInChoices(group.agents, quotas, selectedId)
  const rowProps = {
    selectedId,
    access: group.device?.access,
    quotas,
    updates,
    fixes,
    selectDisabled,
    onSelect,
  }

  if (group.unavailable) {
    const problem = group.agents[0] && agentProblem(group.agents[0], undefined, fixes.viewer)

    return (
      <MenuItem
        icon={<BoxIcon className="h-4 w-4" />}
        closeOnClick={false}
        onClick={() => problem?.fix && fixes.run(problem.fix)}
        hint={problem?.fix && <AgentFixChip fix={problem.fix} fixes={fixes} />}
      >
        {/* The owner goes on its own line, so the computer keeps its name. */}
        <span className="block min-w-0">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium text-secondary">{group.label}</span>
            {current && <Check aria-label={t('Current computer')} className="h-3 w-3 shrink-0" />}
            <span className="shrink-0 text-[11px] text-tertiary">
              · {problem?.reason ?? t('Offline')}
            </span>
          </span>
          <QuietLine text={sharedBy} />
        </span>
      </MenuItem>
    )
  }

  return (
    <MenuGroup aria-label={group.label}>
      <div title={metrics?.capacity} className="flex items-start gap-2.5 px-2.5 pb-1 pt-2">
        <BoxIcon aria-hidden className="mt-px h-3.5 w-3.5 shrink-0 text-tertiary" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-secondary">
            <span className="truncate">{group.label}</span>
            {current && <Check aria-label={t('Current computer')} className="h-3 w-3 shrink-0" />}
          </span>
          <QuietLine text={sharedBy} />
          {metrics && <SelectorBoxMeters metrics={metrics} diskHint={diskHint} />}
        </span>
      </div>
      {showSharedComputerDisclosure(group) && (
        <p className="px-2.5 pb-1.5 text-[11px] leading-snug text-secondary">
          {SHARED_COMPUTER_PRIVACY} <SharedComputerLearnMore />
        </p>
      )}
      {listed.map((instance) => (
        <AgentRow key={instance.id} instance={instance} {...rowProps} />
      ))}
      {signIn.length > 0 && (
        <MenuItem
          icon={<LogIn className="h-3.5 w-3.5" />}
          closeOnClick={false}
          onClick={() => setShowSignIn((shown) => !shown)}
          hint={
            <ChevronDown
              aria-hidden
              className={clsx('h-3 w-3 transition-transform', showSignIn && 'rotate-180')}
            />
          }
        >
          <span className="text-secondary">{t('Sign in to another runtime…')}</span>
        </MenuItem>
      )}
      {showSignIn &&
        signIn.map((instance) => <AgentRow key={instance.id} instance={instance} {...rowProps} />)}
    </MenuGroup>
  )
}
