import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar.tsx'
import { Button } from '../../components/ui/button.tsx'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group.tsx'
import { t } from '../../i18n/index.ts'

import {
  decisionCategoryLabel,
  extractDecisionMedia,
  previewDecisionBody,
  quickDecisionChoices,
  typedDecision,
} from './decisionMedia.ts'
import { DecisionMediaStrip } from './DecisionMediaStrip.tsx'

import type { InboxQuestion } from '../inbox/inboxItems.ts'
import type { InboxReply } from '../inbox/useInbox.ts'

function asker(row: InboxQuestion) {
  return row.bot?.title || row.conversation.title || t('Untitled task')
}

/**
 * The decision on top of the deck: who asks, what, the draft it is about, and
 * the answers it takes in place — its own options, typed words, or a dismissal.
 */
export function DecisionDeckCard({
  row,
  onOpen,
  onAnswer,
  onSkip,
}: {
  row: InboxQuestion
  onOpen: (sessionId: string) => void
  /** Answers in place; without it the card only opens its conversation. */
  onAnswer?: (reply: InboxReply) => void
  /** Moves the card to the back of the deck; absent when it is the only one. */
  onSkip?: () => void
}) {
  const who = row.bot ?? row.conversation
  const badge = decisionCategoryLabel(row.request.category)
  const preview = previewDecisionBody(row.request.body)
  const media = extractDecisionMedia(row.request.body)
  const choices = onAnswer ? quickDecisionChoices(row.request) : []
  const typed = onAnswer !== undefined && typedDecision(row.request)
  const open = () => onOpen(row.conversation.sessionId)

  return (
    <article
      className="business-home-decision"
      aria-label={`${asker(row)}: ${row.request.question}`}
    >
      <header className="business-home-decision-head">
        <AgentAvatar
          agentId={who.sessionId}
          avatar={who.avatar}
          avatarBackground={who.avatarBackground}
          provider={who.agentRuntime}
          size={22}
          showBadge={false}
        />
        <span className="business-home-decision-meta">
          <b>{asker(row)}</b>
          {badge && <em>{badge}</em>}
        </span>
        <button type="button" className="business-home-decision-open" onClick={open}>
          {t('Open chat')}
          <ArrowUpRight aria-hidden size={12} />
        </button>
      </header>
      <p className="business-home-decision-question">{row.request.question}</p>
      {preview && <p className="business-home-decision-preview">{preview}</p>}
      <DecisionMediaStrip media={media} />
      {choices.length > 0 && (
        <div className="business-home-decision-actions">
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              title={choice}
              onClick={() => onAnswer?.({ choices: [choice] })}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
      {onAnswer && typed && <DecisionReply folded={choices.length > 0} onAnswer={onAnswer} />}
      {onAnswer && choices.length === 0 && !typed && (
        <Button className="self-start" variant="secondary" size="xs" onClick={open}>
          {t('Answer in chat')}
          <ArrowUpRight aria-hidden size={12} />
        </Button>
      )}
      <DeckFooter onDismiss={onAnswer && (() => onAnswer({ dismissed: true }))} onSkip={onSkip} />
    </article>
  )
}

/** Words typed on the card, sent as the Inbox's answer field sends them; behind "Or reply…" beside options. */
function DecisionReply({
  folded,
  onAnswer,
}: {
  folded: boolean
  onAnswer: (reply: InboxReply) => void
}) {
  const [open, setOpen] = useState(!folded)
  const [draft, setDraft] = useState('')

  if (!open) {
    return (
      <button type="button" className="business-home-decision-other" onClick={() => setOpen(true)}>
        {t('Or reply…')}
      </button>
    )
  }

  return (
    <form
      className="business-home-decision-reply"
      onSubmit={(event) => {
        event.preventDefault()
        const text = draft.trim()

        if (!text) return
        setDraft('')
        onAnswer({ text })
      }}
    >
      <InputGroup className="business-home-decision-field">
        <InputGroupInput
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('Type your answer…')}
          aria-label={t('Your answer')}
          // Asked for by "Or reply…"; a card that opens with the field never takes focus itself.
          autoFocus={folded}
        />
      </InputGroup>
      <Button type="submit" variant="primary" size="xs" disabled={!draft.trim()}>
        {t('Submit')}
      </Button>
    </form>
  )
}

/** Clearing the card for good, or putting it to the back of the deck. */
function DeckFooter({ onDismiss, onSkip }: { onDismiss?: () => void; onSkip?: () => void }) {
  if (!onDismiss && !onSkip) return null

  return (
    <footer className="business-home-deck-footer">
      {onDismiss && (
        <Button variant="ghost" size="xs" onClick={onDismiss}>
          {t('Dismiss')}
        </Button>
      )}
      {onSkip && (
        <Button className="ml-auto" variant="ghost" size="xs" onClick={onSkip}>
          {t('Skip')}
          <ArrowRight aria-hidden size={12} />
        </Button>
      )}
    </footer>
  )
}
