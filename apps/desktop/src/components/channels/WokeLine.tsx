import { Bot } from 'lucide-react'

import { locale, t } from '../../i18n'

import type { ChannelAgent } from '../../api'

function wokeText(woke: string[], agents: ChannelAgent[]) {
  if (woke.length === 0) return t('No bots woken')
  if (agents.every((agent) => woke.includes(agent.sessionId))) return t('Routed to all bots')
  const names = agents
    .filter((agent) => woke.includes(agent.sessionId) && agent.title)
    .map((agent) => agent.title)

  return names.length > 0
    ? t('Routed to {names}', {
        names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(names),
      })
    : null
}

/** "Routed to Scout and Scribe" beneath a person's post; Bots no longer in the chat go unnamed. */
export function WokeLine({ woke, agents }: { woke: string[]; agents: ChannelAgent[] }) {
  const text = wokeText(woke, agents)

  if (!text) return null

  return (
    <span
      className="flex items-center gap-1 px-1 text-[11px] leading-4 text-tertiary"
      data-wake-recipients={woke.join(' ')}
    >
      <Bot size={11} aria-hidden />
      {text}
    </span>
  )
}
