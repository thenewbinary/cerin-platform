import { AtSign, Bot, ChevronDown, Sparkles } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'
import { toast } from '../ui/toast'

import type { ChannelAgent, ChannelRoutingMode } from '../../api/agent-types'

export type ShareChannel = {
  agents: ChannelAgent[]
  ownerId: string
  /** Which Bots a post wakes; the Share card shows it once the chat has more than one. */
  routingMode: ChannelRoutingMode
  onAgentsChange: () => void
}

// Which Bots a group chat post wakes when it @mentions none of them.
const ROUTING_OPTIONS: {
  value: ChannelRoutingMode
  title: string
  detail: string
  Icon: typeof Bot
}[] = [
  {
    value: 'smart',
    title: t('Smart routing'),
    detail: t('Wakes the right bots automatically'),
    Icon: Sparkles,
  },
  {
    value: 'all',
    title: t('All bots'),
    detail: t('Every message wakes all bots in this chat'),
    Icon: Bot,
  },
  {
    value: 'mentions',
    title: t('Mentions only'),
    detail: t('Bots reply only when @mentioned or @all'),
    Icon: AtSign,
  },
]

/** Which Bots in a group chat answer a post; only the owner changes it. */
function ChannelRoutingRow({
  value,
  canManage,
  onChange,
}: {
  value: ChannelRoutingMode
  canManage: boolean
  onChange: (value: ChannelRoutingMode) => void
}) {
  const current = ROUTING_OPTIONS.find((option) => option.value === value) ?? ROUTING_OPTIONS[0]
  const body = (
    <>
      <current.Icon className="h-3.5 w-3.5 shrink-0 text-tertiary" strokeWidth={2} />
      <span className="min-w-0 flex-1 text-left leading-tight">
        <span className="block text-[12px] text-main">{current.title}</span>
        <span className="block text-[11px] text-tertiary">{current.detail}</span>
      </span>
    </>
  )

  if (!canManage) {
    return (
      <div className="flex items-center gap-2 px-2.5 py-1.5" data-routing-mode={current.value}>
        {body}
      </div>
    )
  }

  return (
    <Menu>
      <MenuTrigger
        className="flex w-full items-center gap-2 px-2.5 py-1.5 transition-colors hover:bg-state-hover data-[popup-open]:bg-state-selected"
        data-routing-mode={current.value}
      >
        {body}
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-tertiary" strokeWidth={2} />
      </MenuTrigger>
      <MenuContent align="end" className="w-[240px]">
        {ROUTING_OPTIONS.map((option) => (
          <MenuItem
            key={option.value}
            selected={option.value === value}
            icon={<option.Icon className="h-3.5 w-3.5" strokeWidth={2} />}
            onClick={() => option.value !== value && onChange(option.value)}
          >
            <span className="block">{option.title}</span>
            <span className="block text-[11px] text-tertiary">{option.detail}</span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

/**
 * The Share card's routing row for a group chat with several Bots. The owner's pick
 * shows at once and stays until the chat reloads with any mode, or goes back if the
 * change fails.
 */
export function ChannelRouting({
  sessionId,
  teamId,
  canManage,
  channel,
}: {
  sessionId: string
  teamId: string
  canManage: boolean
  channel: ShareChannel
}) {
  const [picked, setPicked] = useState<{
    value: ChannelRoutingMode
    over: ChannelRoutingMode
  } | null>(null)
  const [pending, setPending] = useState(false)

  if (picked && picked.over !== channel.routingMode) setPicked(null)
  if (channel.agents.length < 2) return null

  const change = (value: ChannelRoutingMode) => {
    setPicked({ value, over: channel.routingMode })
    setPending(true)
    api
      .agentSetChannelRoutingMode(sessionId, teamId, value)
      .then(() => channel.onAgentsChange())
      .catch((err: unknown) => {
        setPicked(null)
        toast.apiError(t('Failed to change routing'), err)
      })
      .finally(() => setPending(false))
  }

  return (
    <div className="border-t border-line-control/60">
      <ChannelRoutingRow
        value={picked?.value ?? channel.routingMode}
        canManage={canManage && !pending}
        onChange={change}
      />
    </div>
  )
}
