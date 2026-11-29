import { ArrowUpRight } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import { t } from '../../i18n/index.ts'

import { homeTime } from './businessHomeFormat.ts'

import type { InboxQuestion } from '../inbox/inboxItems.ts'

const SHOWN = 3

function asker(row: InboxQuestion) {
  return row.bot?.title || row.conversation.title || t('Untitled task')
}

/** Decisions waiting on the member, each named by its own question. */
export function HomeAttention({
  questions,
  failed,
  checkedAt,
  problems,
  onOpen,
  onSources,
}: {
  questions: readonly InboxQuestion[] | null
  failed: boolean
  /** When the Inbox last answered; 0 when it never has. */
  checkedAt: number
  problems: number
  onOpen: (sessionId: string) => void
  onSources: () => void
}) {
  const rows = questions ?? []
  const total = rows.length + problems

  return (
    <section className="business-home-attention" aria-label={t('What needs me?')}>
      <span className="business-home-attention-label">
        {t('Needs you')} <b>{failed ? '—' : questions === null ? '…' : total}</b>
      </span>
      {failed && (
        <small role="status">
          {t('Decisions could not refresh.')}
          {checkedAt ? ` ${t('Checked')} ${homeTime(checkedAt)}` : ''}
        </small>
      )}
      {rows.slice(0, SHOWN).map((row) => {
        const who = row.bot ?? row.conversation

        return (
          <button
            type="button"
            key={row.request.id}
            className="business-home-decision"
            title={`${asker(row)}: ${row.request.question}`}
            aria-label={`${asker(row)}: ${row.request.question}`}
            onClick={() => onOpen(row.conversation.sessionId)}
          >
            <AgentAvatar
              agentId={who.sessionId}
              avatar={who.avatar}
              avatarBackground={who.avatarBackground}
              provider={who.agentRuntime}
              size={20}
              showBadge={false}
            />
            <span>{row.request.question}</span>
            <ArrowUpRight aria-hidden size={13} />
          </button>
        )
      })}
      {rows.length > SHOWN && (
        <details className="business-home-more">
          <summary>+{rows.length - SHOWN}</summary>
          {rows.slice(SHOWN).map((row) => (
            <button
              type="button"
              key={row.request.id}
              onClick={() => onOpen(row.conversation.sessionId)}
            >
              {asker(row)}: {row.request.question}
            </button>
          ))}
        </details>
      )}
      {problems > 0 && (
        <button type="button" className="business-home-decision" onClick={onSources}>
          <span>
            {t('Check source access')} · {problems}
          </span>
          <ArrowUpRight aria-hidden size={13} />
        </button>
      )}
      {!failed && questions?.length === 0 && (
        <small>
          {t('No decisions waiting on you.')}
          {checkedAt ? ` ${t('Checked')} ${homeTime(checkedAt)}` : ''}
        </small>
      )}
    </section>
  )
}
