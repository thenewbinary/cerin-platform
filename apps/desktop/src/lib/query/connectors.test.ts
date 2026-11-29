import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'

import type {
  BusinessConnectorCatalogPage,
  BusinessConnectorCatalogQuery,
} from '../../types/business-connectors.ts'

mock.module('../../api.ts', { namedExports: { api: {} } })

const { CATALOG_PAGE_LIMIT, connectorCatalogQuery, retryCatalogRead, revisionsDiffer } =
  await import('./connectors.ts')
const { queryKeys } = await import('./keys.ts')

const page = (cursor: string | null, revision = 'r1'): BusinessConnectorCatalogPage => ({
  enabled: true,
  scope: 'all',
  entries: [],
  groups: [],
  nextCursor: cursor,
  stale: false,
  revision,
})

test('one bounded first page, and a further page only when asked', async () => {
  const reads: BusinessConnectorCatalogQuery[] = []
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const options = connectorCatalogQuery(
    'team-1',
    { q: 'books', scope: 'all', group: null },
    (_teamId, query) => {
      reads.push(query)

      return Promise.resolve(page(reads.length < 3 ? `c${reads.length}` : null))
    },
  )

  const observer = new InfiniteQueryObserver(client, options)
  const unsubscribe = observer.subscribe(() => {})

  await new Promise((resolve) => setTimeout(resolve, 10))
  // The server has more, but nothing drains it.
  assert.deepEqual(reads, [{ q: 'books', scope: 'all', limit: CATALOG_PAGE_LIMIT }])
  assert.equal(observer.getCurrentResult().hasNextPage, true)
  await observer.fetchNextPage()
  assert.equal(reads.length, 2)
  assert.equal(reads[1].cursor, 'c1')
  assert.equal(observer.getCurrentResult().data?.pages.length, 2)
  unsubscribe()
})

test('each search, scope and group is its own page sequence under the team', () => {
  const a = connectorCatalogQuery('t', { q: 'books', scope: 'all', group: null }).queryKey
  const b = connectorCatalogQuery('t', { q: 'book', scope: 'all', group: null }).queryKey
  const c = connectorCatalogQuery('t', { q: '', scope: 'business', group: 'finance' }).queryKey
  const other = connectorCatalogQuery('u', { q: 'books', scope: 'all', group: null }).queryKey

  assert.notDeepEqual(a, b)
  assert.notDeepEqual(a, other)
  assert.deepEqual(a.slice(0, 2), ['team', 't'])
  assert.deepEqual(c.slice(0, 3), queryKeys.connectorCatalog('t'))
})

test('an older backend without the catalog is not retried; a lost answer is, once', () => {
  const routeMissing = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({
      message: 'Route GET /teams/t/connectors/catalog not found',
      code: 'route_not_found',
    })}`,
  )

  assert.equal(retryCatalogRead(0, routeMissing), false)
  assert.equal(retryCatalogRead(0, new Error('fetch failed')), true)
  assert.equal(retryCatalogRead(1, new Error('fetch failed')), false)
})

test('pages from two catalog revisions are not stitched together', () => {
  assert.equal(revisionsDiffer([page('a'), page(null)]), false)
  assert.equal(revisionsDiffer([page('a', 'r1'), page(null, 'r2')]), true)
  assert.equal(revisionsDiffer([]), false)
})

test('a search longer than the server accepts is cut, not rejected', async () => {
  const reads: BusinessConnectorCatalogQuery[] = []
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await client.fetchInfiniteQuery(
    connectorCatalogQuery('t', { q: 'x'.repeat(120), scope: 'all', group: null }, (_t, q) => {
      reads.push(q)

      return Promise.resolve(page(null))
    }),
  )
  assert.equal(reads[0].q?.length, 80)
})
