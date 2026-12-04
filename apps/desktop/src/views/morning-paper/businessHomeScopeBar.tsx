import { ChevronDown, Users } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../../components/ui/menu.tsx'
import { t } from '../../i18n/index.ts'

import { HOME_SCOPE_ALL } from './businessHomeScope.ts'

import type { HomeScope } from './businessHomeScope.ts'
import type { AgentConversation } from '../../api/agent-types.ts'

function BotAvatar({ bot, size }: { bot: AgentConversation; size: number }) {
  return (
    <AgentAvatar
      agentId={bot.sessionId}
      avatar={bot.avatar}
      avatarBackground={bot.avatarBackground}
      provider={bot.agentRuntime}
      size={size}
      showBadge={false}
    />
  )
}

/** All, then each Bot, in one menu: picking one narrows decisions, work and schedules to it. */
export function HomeScopeBar({
  scopes,
  value,
  onChange,
}: {
  scopes: readonly HomeScope[]
  value: string
  onChange: (id: string) => void
}) {
  if (scopes.length === 0) return null

  const bots = scopes.flatMap((scope) => ('bot' in scope ? [scope] : []))
  const active = bots.find((scope) => scope.id === value)?.bot

  return (
    <Menu>
      <MenuTrigger
        render={
          <button type="button" className="business-home-scope">
            {active ? (
              <BotAvatar bot={active} size={20} />
            ) : (
              <span className="business-home-scope-all">
                <Users size={14} />
              </span>
            )}
            <span className="business-home-scope-name">
              {active ? active.title.trim() : t('All bots ({count})', { count: bots.length })}
            </span>
            <ChevronDown size={14} />
          </button>
        }
      />
      <MenuContent align="start" className="min-w-[220px]">
        <MenuItem
          icon={<Users className="h-3.5 w-3.5" />}
          selected={!active}
          onClick={() => onChange(HOME_SCOPE_ALL)}
        >
          {t('All bots')}
        </MenuItem>
        <MenuSeparator />
        {/* Scrolls on its own, so fifteen Bots and more keep the menu compact. */}
        <MenuGroup className="max-h-72 overflow-y-auto scrollbar-thin">
          {bots.map((scope) => (
            <MenuItem
              key={scope.id}
              icon={<BotAvatar bot={scope.bot} size={16} />}
              selected={scope.id === value}
              onClick={() => onChange(scope.id)}
            >
              <span className="truncate">{scope.bot.title.trim()}</span>
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}
