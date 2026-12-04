/** The member's deck: the order they are working through and the card on top. */
export type DeckState = { order: readonly string[]; active: string | null }

/**
 * The deck for the decisions still open, `ids` in the order they arrived. Cards
 * keep the order the member left them in and new ones join at the back. When the
 * card on top is answered elsewhere, the one after it takes its place.
 */
export function deckView(state: DeckState, ids: readonly string[]) {
  const live = new Set(ids)
  const kept = new Set(state.order)
  const deck = [...state.order.filter((id) => live.has(id)), ...ids.filter((id) => !kept.has(id))]
  const at = state.active === null ? 0 : deck.indexOf(state.active)

  if (at >= 0 || deck.length === 0) return { deck, index: Math.max(at, 0) }
  const after = state.order.slice(state.order.indexOf(state.active ?? '') + 1)
  const next = after.find((id) => live.has(id))

  return { deck, index: next ? deck.indexOf(next) : deck.length - 1 }
}

/** A deck of two or more with its top card moved to the back, and the card that rises in its place. */
export function skipCard(deck: readonly string[], index: number): DeckState {
  const rest = deck.filter((_, at) => at !== index)

  return { order: [...rest, deck[index]], active: rest[index % rest.length] }
}

/** The card shown once the one at `index` is answered: the next, or else the one before. */
export function afterAnswer(deck: readonly string[], index: number): DeckState {
  const next = index + 1 < deck.length ? index + 1 : Math.max(index - 1, 0)

  return { order: deck, active: deck[next] }
}
