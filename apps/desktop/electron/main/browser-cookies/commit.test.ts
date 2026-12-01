import assert from 'node:assert/strict'
import { test } from 'node:test'

import { commitCookies } from './commit.ts'

import type { BrowserCookieRecord } from './types.ts'
import type { CookiesSetDetails } from 'electron'

const hostOnly: BrowserCookieRecord = {
  name: 'session',
  value: 'one',
  host: 'auth.example.com',
  hostOnly: true,
  path: '/login',
  secure: true,
  httpOnly: true,
  expirationDate: 2_000_000_000,
  sameSite: 'lax',
}

const domain: BrowserCookieRecord = {
  ...hostOnly,
  name: 'shared',
  host: 'example.com',
  hostOnly: false,
  secure: false,
  httpOnly: false,
  sameSite: 'unspecified',
}

function writer(
  options: {
    abortAfterSet?: AbortController
    failSet?: number
    failFlush?: boolean
  } = {},
) {
  const sets: CookiesSetDetails[] = []
  let flushCalls = 0

  return {
    sets,
    flushCalls: () => flushCalls,
    set: async (details: CookiesSetDetails) => {
      sets.push(details)
      if (options.abortAfterSet && sets.length === 1) options.abortAfterSet.abort()
      if (sets.length === options.failSet) throw new Error('set failed')
    },
    flushStore: async () => {
      flushCalls += 1
      if (options.failFlush) throw new Error('flush failed')
    },
  }
}

test('host-only cookies omit domain while domain cookies keep their exact broader scope', async () => {
  const sink = writer()
  const result = await commitCookies(sink, [hostOnly, domain], 0, new AbortController().signal)

  assert.equal(result.outcome, 'commit-completed')
  assert.equal(result.applied, 2)
  assert.equal('domain' in sink.sets[0], false)
  assert.equal(sink.sets[0].url, 'https://auth.example.com/login')
  assert.equal(sink.sets[0].sameSite, 'lax')
  assert.equal(sink.sets[1].domain, '.example.com')
  assert.equal(sink.sets[1].url, 'http://example.com/login')
  assert.equal(sink.flushCalls(), 1)
})

test('cancellation before the first mutation writes and flushes nothing', async () => {
  const controller = new AbortController()
  const sink = writer()

  controller.abort()
  const result = await commitCookies(sink, [hostOnly], 3, controller.signal)

  assert.deepEqual(
    [result.outcome, result.applied, result.skipped, sink.sets.length, sink.flushCalls()],
    ['canceled-before-commit', 0, 4, 0, 0],
  )
})

test('cancellation after the first accepted set cannot abort or report zero mutations', async () => {
  const controller = new AbortController()
  const sink = writer({ abortAfterSet: controller })
  const result = await commitCookies(sink, [hostOnly, domain], 0, controller.signal)

  assert.equal(result.outcome, 'commit-completed')
  assert.equal(result.applied, 2)
  assert.equal(result.failed, 0)
  assert.equal(sink.sets.length, 2)
  assert.equal(sink.flushCalls(), 1)
})

test('a write failure settles the exact partial receipt and still flushes accepted writes', async () => {
  const sink = writer({ failSet: 2 })
  const result = await commitCookies(sink, [hostOnly, domain], 4, new AbortController().signal)

  assert.deepEqual(
    [
      result.outcome,
      result.applied,
      result.skipped,
      result.failed,
      result.durability,
      result.error,
    ],
    ['partial', 1, 4, 1, 'flushed', 'commit-failed'],
  )
  assert.equal(sink.flushCalls(), 1)
})

test('a flush failure never says complete or pretends accepted cookies were not written', async () => {
  const sink = writer({ failFlush: true })
  const result = await commitCookies(sink, [hostOnly], 0, new AbortController().signal)

  assert.deepEqual(
    [result.outcome, result.applied, result.failed, result.durability, result.error],
    ['commit-completed-but-flush-failed', 1, 0, 'failed', 'flush-failed'],
  )
})

test('a zero-row import reports not-written without a flush', async () => {
  const sink = writer()
  const result = await commitCookies(sink, [], 2, new AbortController().signal)

  assert.deepEqual(
    [result.outcome, result.applied, result.skipped, result.durability],
    ['commit-completed', 0, 2, 'not-written'],
  )
  assert.equal(sink.flushCalls(), 0)
})
