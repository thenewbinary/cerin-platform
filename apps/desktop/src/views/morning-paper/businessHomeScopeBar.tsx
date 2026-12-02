import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import { t } from '../../i18n/index.ts'

import type { HomeScope } from './businessHomeScope.ts'

/** All, then each Bot: pressing one narrows decisions, work and schedules to it. */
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

  return (
    <div className="business-home-scope" role="group" aria-label={t('Bots')}>
      {scopes.map((scope) => {
        const bot = 'bot' in scope ? scope.bot : undefined

        return (
          <button
            key={scope.id}
            type="button"
            aria-pressed={scope.id === value}
            data-bot={bot ? '' : undefined}
            onClick={() => onChange(scope.id)}
          >
            {bot && (
              <AgentAvatar
                agentId={bot.sessionId}
                avatar={bot.avatar}
                avatarBackground={bot.avatarBackground}
                provider={bot.agentRuntime}
                size={18}
                showBadge={false}
              />
            )}
            <span className="business-home-scope-name">{bot ? bot.title.trim() : t('All')}</span>
          </button>
        )
      })}
    </div>
  )
}
