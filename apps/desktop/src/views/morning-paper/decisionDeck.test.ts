import assert from 'node:assert/strict'
import test from 'node:test'

import { afterAnswer, deckView, skipCard } from './decisionDeck.ts'

test('a fresh deck is the decisions in arrival order, the first on top', () => {
  assert.deepEqual(deckView({ order: [], active: null }, ['a', 'b', 'c']), {
    deck: ['a', 'b', 'c'],
    index: 0,
  })
  assert.deepEqual(deckView({ order: [], active: null }, []), { deck: [], index: 0 })
})

test('the member’s order holds and new decisions join at the back', () => {
  assert.deepEqual(deckView({ order: ['c', 'a', 'b'], active: 'a' }, ['a', 'b', 'c', 'd']), {
    deck: ['c', 'a', 'b', 'd'],
    index: 1,
  })
})

test('when the top card goes, the one after it rises, or the last when none follows', () => {
  assert.deepEqual(deckView({ order: ['a', 'b', 'c'], active: 'b' }, ['a', 'c']), {
    deck: ['a', 'c'],
    index: 1,
  })
  assert.deepEqual(deckView({ order: ['a', 'b', 'c'], active: 'c' }, ['a', 'b']), {
    deck: ['a', 'b'],
    index: 1,
  })
  assert.deepEqual(deckView({ order: ['a', 'b'], active: 'b' }, []), { deck: [], index: 0 })
})

test('Skip sends the top card to the back, and from the last card wraps to the first', () => {
  assert.deepEqual(skipCard(['a', 'b', 'c'], 0), { order: ['b', 'c', 'a'], active: 'b' })
  assert.deepEqual(skipCard(['a', 'b', 'c'], 2), { order: ['a', 'b', 'c'], active: 'a' })
})

test('an answer shows the next card, or the one before at the end of the deck', () => {
  assert.deepEqual(afterAnswer(['a', 'b'], 0).active, 'b')
  assert.deepEqual(afterAnswer(['a', 'b'], 1).active, 'a')
  assert.deepEqual(afterAnswer(['a'], 0).active, 'a')
})
