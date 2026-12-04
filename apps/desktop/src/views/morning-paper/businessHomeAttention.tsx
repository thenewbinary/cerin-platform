import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '../../components/ui/icon-button.tsx'
import { t } from '../../i18n/index.ts'

import { homeTime } from './businessHomeFormat.ts'
import { afterAnswer, deckView, skipCard } from './decisionDeck.ts'
import { DecisionDeckCard } from './DecisionDeckCard.tsx'

import type { DeckState } from './decisionDeck.ts'
import type { InboxQuestion } from '../inbox/inboxItems.ts'
import type { InboxReply } from '../inbox/useInbox.ts'
import type { ReactNode } from 'react'

/** Decisions waiting on the member, as a deck worked through one card at a time. */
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
  const [state, setState] = useState<DeckState>({ order: [], active: null })
  const rows = questions ?? []
  const { deck, index } = deckView(
    state,
    rows.map((row) => row.request.id),
  )
  const shown = deck[index] ?? null

  // Pin the card on top and the deck's order, so a decision polled in joins at the
  // back instead of taking the place of the card being answered.
  if (shown !== state.active || deck.some((id, at) => id !== state.order[at]))
    setState({ order: deck, active: shown })

  const row = rows.find((candidate) => candidate.request.id === shown)
  const many = deck.length > 1
  const go = (to: number) => setState({ order: deck, active: deck[to] })

  return (
    <section
      className="business-home-attention"
      data-empty={row ? undefined : ''}
      aria-label={t('What needs me?')}
    >
      <AttentionHead
        questions={questions}
        failed={failed}
        checkedAt={checkedAt}
        problems={problems}
        onSources={onSources}
      >
        {many && <DeckNav index={index} size={deck.length} onGo={go} />}
      </AttentionHead>
      {row && (
        <div className="business-home-deck" data-depth={Math.min(deck.length - 1, 2)}>
          {deck.length > 2 && <span className="business-home-deck-layer" data-layer="2" />}
          {many && <span className="business-home-deck-layer" data-layer="1" />}
          <DecisionDeckCard
            key={row.request.id}
            row={row}
            onOpen={onOpen}
            onAnswer={
              onAnswer &&
              ((reply) => {
                setState(afterAnswer(deck, index))
                onAnswer(row, reply)
              })
            }
            onSkip={many ? () => setState(skipCard(deck, index)) : undefined}
          />
        </div>
      )}
    </section>
  )
}

/** The count, whether it is current, and source access to fix; `children` is the deck's place. */
function AttentionHead({
  questions,
  failed,
  checkedAt,
  problems,
  onSources,
  children,
}: {
  questions: readonly InboxQuestion[] | null
  failed: boolean
  checkedAt: number
  problems: number
  onSources: () => void
  children: ReactNode
}) {
  const checked = checkedAt ? `${t('Checked')} ${homeTime(checkedAt)}` : ''
  let count: number | string = (questions?.length ?? 0) + problems

  if (failed) count = '—'
  else if (questions === null) count = '…'

  return (
    <header className="business-home-attention-head">
      <span className="business-home-attention-label">
        {t('Needs you')} <b>{count}</b>
      </span>
      {failed && (
        <small role="status">
          {[t('Decisions could not refresh.'), checked].filter(Boolean).join(' ')}
        </small>
      )}
      {!failed && questions?.length === 0 && problems === 0 && (
        <small>{[t('All caught up'), checked].filter(Boolean).join(' · ')}</small>
      )}
      {problems > 0 && (
        <button type="button" className="business-home-attention-alert" onClick={onSources}>
          {t('Check source access')} · {problems}
          <ArrowUpRight aria-hidden size={12} />
        </button>
      )}
      {children}
    </header>
  )
}

/** Where the member is in the deck, and a step either way. */
function DeckNav({
  index,
  size,
  onGo,
}: {
  index: number
  size: number
  onGo: (to: number) => void
}) {
  return (
    <span className="business-home-deck-nav">
      <IconButton
        size="sm"
        label={t('Previous')}
        icon={<ChevronLeft aria-hidden />}
        disabled={index === 0}
        onClick={() => onGo(index - 1)}
      />
      <span aria-live="polite">{t('Card {n} of {total}', { n: index + 1, total: size })}</span>
      <IconButton
        size="sm"
        label={t('Next')}
        icon={<ChevronRight aria-hidden />}
        disabled={index === size - 1}
        onClick={() => onGo(index + 1)}
      />
    </span>
  )
}
