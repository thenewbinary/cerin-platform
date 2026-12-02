import { ArrowUpRight } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import { t } from '../../i18n/index.ts'

import { homeTime } from './businessHomeFormat.ts'
import {
  decisionCategoryLabel,
  extractDecisionMedia,
  previewDecisionBody,
  quickDecisionChoices,
} from './decisionMedia.ts'
import { DecisionMediaStrip } from './DecisionMediaStrip.tsx'

import type { InboxQuestion } from '../inbox/inboxItems.ts'
import type { InboxReply } from '../inbox/useInbox.ts'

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
  onAnswer,
  onSources,
}: {
  questions: readonly InboxQuestion[] | null
  failed: boolean
  /** When the Inbox last answered; 0 when it never has. */
  checkedAt: number
  problems: number
  onOpen: (sessionId: string) => void
  /** Answers in place; without it a decision only opens its conversation. */
  onAnswer?: (row: InboxQuestion, reply: InboxReply) => void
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
      {rows.slice(0, SHOWN).map((row) => (
        <HomeDecision key={row.request.id} row={row} onOpen={onOpen} onAnswer={onAnswer} />
      ))}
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

/** One decision: who asks, what, the draft it is about, and its one-click answers. */
function HomeDecision({
  row,
  onOpen,
  onAnswer,
}: {
  row: InboxQuestion
  onOpen: (sessionId: string) => void
  onAnswer?: (row: InboxQuestion, reply: InboxReply) => void
}) {
  const who = row.bot ?? row.conversation
  const badge = decisionCategoryLabel(row.request.category)
  const preview = previewDecisionBody(row.request.body)
  const media = extractDecisionMedia(row.request.body)
  const choices = onAnswer ? quickDecisionChoices(row.request) : []

  return (
    <div className="business-home-decision-card">
      <button
        type="button"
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
        <span className="business-home-decision-body">
          <span className="business-home-decision-meta">
            <b>{asker(row)}</b>
            {badge && <em>{badge}</em>}
          </span>
          <span className="business-home-decision-question">{row.request.question}</span>
          {preview && <span className="business-home-decision-preview">{preview}</span>}
          <DecisionMediaStrip media={media} />
        </span>
        <ArrowUpRight aria-hidden size={13} />
      </button>
      {choices.length > 0 && (
        <div className="business-home-decision-actions">
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              title={choice}
              onClick={() => onAnswer?.(row, { choices: [choice] })}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
